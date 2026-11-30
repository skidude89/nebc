"""Pre-build the map's slope-angle tiles from lidar, for the area around each zone.

Run from the project root, after build_data.py:  python scripts/build_slope.py
Needs Pillow. Takes several minutes. Replaces site/tiles/slope/ and site/data/slope.json.

Method: elevation on a 2 m ground grid, slope by central difference across 4 m.
Source: NH GRANIT 2022 lidar in New Hampshire, USGS 3DEP elsewhere and to fill gaps.
Colours and bands are read from site/js/ratings.js.
"""
import io, json, math, pathlib, re, shutil, time, urllib.parse, urllib.request
from array import array

from PIL import Image  # pip install pillow

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
TILES = SITE / "tiles" / "slope"
MANIFEST = SITE / "data" / "slope.json"

NH = "https://granit24a.sr.unh.edu/image/rest/services/ImageServices/LiDAR_Bare_Earth_DEM_NH_2022/ImageServer/exportImage"
USGS = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage"
UA = {"User-Agent": "ski-map-prototype/0.1"}

GROUND_M = 2.0          # elevation grid spacing; slope spans two cells (4 m)
MINZOOM, MAXZOOM = 13, 16
BUFFER_M = 1500         # around a zone's mapped lines and pin
PIN_ONLY_M = 2000       # around the pin when there are no mapped lines
CHUNK = 1200            # largest raster side to request at once
R = 6378137.0
HALF = math.pi * R

# Pixel values while building. 1..4 are rating levels 2..5.
GENTLE, NODATA, OUTSIDE = 0, 5, 255


def rating_bands():
    text = (SITE / "js" / "ratings.js").read_text(encoding="utf-8")
    rows = re.findall(r"min: (\d+),\s+max: \d+,.*?rgb: \[(\d+), (\d+), (\d+)\]", text)
    if len(rows) != 5:
        raise SystemExit("couldn't read the five bands from ratings.js")
    cuts = [int(r[0]) for r in rows[1:]]
    colours = [tuple(map(int, r[1:])) for r in rows[1:]]
    return cuts, colours


CUTS, COLOURS = rating_bands()

mx = lambda lon: R * math.radians(lon)
my = lambda lat: R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def zone_box(z):
    """[west, south, east, north] to shade for a zone."""
    if z.get("slopeBox"):
        return z["slopeBox"]
    coords = [(z["pin"][1], z["pin"][0])] + [tuple(c) for t in z["trails"] for c in t["line"]]
    pad = BUFFER_M if z["trails"] else PIN_ONLY_M
    dlat = pad / 111_195
    dlon = dlat / math.cos(math.radians(z["pin"][0]))
    xs, ys = [c[0] for c in coords], [c[1] for c in coords]
    return [round(v, 5) for v in (min(xs) - dlon, min(ys) - dlat, max(xs) + dlon, max(ys) + dlat)]


def fetch(url, bbox, cols, rows, tries=4):
    query = urllib.parse.urlencode({
        "bbox": ",".join(map(str, bbox)), "bboxSR": 3857, "imageSR": 3857, "size": f"{cols},{rows}",
        "format": "tiff", "pixelType": "F32", "interpolation": "RSP_BilinearInterpolation", "f": "image"})
    for n in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(f"{url}?{query}", headers=UA), timeout=240) as r:
                image = Image.open(io.BytesIO(r.read()))
            if image.size != (cols, rows) or image.mode != "F":
                raise RuntimeError(f"unexpected raster {image.size} {image.mode}")
            out = array("f")
            out.frombytes(image.tobytes())
            return out
        except Exception as e:
            if n == tries - 1:
                raise
            print("  retry:", e)
            time.sleep(5 * (n + 1))


def valid(v):
    # New England runs from sea level to 1,917 m. Exactly 0 is how some services mark "outside".
    return -50 < v < 2500 and v != 0.0


def elevation_grid(state, x0, y1, step, cols, rows):
    """Elevation in metres (NaN where unknown) plus the number of cells filled from USGS."""
    grid = array("f", bytes(4 * cols * rows))
    filled = 0
    for top in range(0, rows, CHUNK):
        for left in range(0, cols, CHUNK):
            w, h = min(CHUNK, cols - left), min(CHUNK, rows - top)
            bbox = (x0 + left * step, y1 - (top + h) * step, x0 + (left + w) * step, y1 - top * step)
            part = fetch(NH if state == "NH" else USGS, bbox, w, h)
            bad = [i for i, v in enumerate(part) if not valid(v)]
            if bad and state == "NH":
                backup = fetch(USGS, bbox, w, h)
                for i in bad:
                    part[i] = backup[i]
                    filled += valid(backup[i])
                bad = [i for i in bad if not valid(part[i])]
            for i in bad:
                part[i] = math.nan
            for r in range(h):
                start = (top + r) * cols + left
                grid[start:start + w] = part[r * w:(r + 1) * w]
    return grid, filled


def classify(z, cols, rows, ground):
    out = bytearray(cols * rows)
    t0, t1, t2, t3 = (math.tan(math.radians(d)) ** 2 for d in CUTS)
    for r in range(rows):
        u, d = max(r - 1, 0), min(r + 1, rows - 1)
        dy = (d - u) * ground
        rw, ur, dr = r * cols, u * cols, d * cols
        for c in range(cols):
            left, right = c - 1 if c else 0, c + 1 if c + 1 < cols else c
            gx = (z[rw + right] - z[rw + left]) / ((right - left) * ground)
            gy = (z[dr + c] - z[ur + c]) / dy
            s = gx * gx + gy * gy
            if s != s or z[rw + c] != z[rw + c]:
                out[rw + c] = NODATA
            elif s >= t0:
                out[rw + c] = 4 if s >= t3 else 3 if s >= t2 else 2 if s >= t1 else 1
    return out


def paint(tiles, classes, cols, rows, x0, y1, step, box):
    """Copy a zone's class grid into the max-zoom tiles, clipped to its box."""
    size = 2 * HALF / 2 ** MAXZOOM
    px = size / 256
    west, south, east, north = mx(box[0]), my(box[1]), mx(box[2]), my(box[3])
    for tx in range(int((west + HALF) // size), int((east + HALF) // size) + 1):
        for ty in range(int((HALF - north) // size), int((HALF - south) // size) + 1):
            tile = tiles.setdefault((tx, ty), bytearray([OUTSIDE]) * 65536)
            xs = [-HALF + tx * size + (i + 0.5) * px for i in range(256)]
            inside = [i for i, x in enumerate(xs) if west <= x <= east]
            if not inside:
                continue
            first, last = inside[0], inside[-1] + 1
            columns = [min(cols - 1, max(0, int((x - x0) / step))) for x in xs[first:last]]
            for j in range(256):
                y = HALF - ty * size - (j + 0.5) * px
                if not south <= y <= north:
                    continue
                base = min(rows - 1, max(0, int((y1 - y) / step))) * cols
                tile[j * 256 + first:j * 256 + last] = bytes(classes[base + c] for c in columns)


def shrink(children):
    """One level of overview. Of each 2x2 block keep the second-steepest value, so that
    zooming out doesn't average steep ground away, and one noisy cell can't paint a block."""
    parents = {}
    for (x, y), tile in children.items():
        parent = parents.setdefault((x // 2, y // 2), bytearray([OUTSIDE]) * 65536)
        ox, oy = (x % 2) * 128, (y % 2) * 128
        for j in range(128):
            a, b = j * 512, j * 512 + 256
            for i in range(128):
                k = 2 * i
                block = (tile[a + k], tile[a + k + 1], tile[b + k], tile[b + k + 1])
                if block[0] == block[1] == block[2] == block[3]:
                    value = block[0]
                else:
                    known = sorted(v for v in block if v < NODATA)
                    value = (known[-2] if len(known) > 1 else known[0]) if known else min(block)
                parent[(oy + j) * 256 + ox + i] = value
    return parents


def save(tiles, zoom):
    palette = [0, 0, 0] + [c for colour in COLOURS for c in colour] + [120, 120, 120]
    alpha = bytes([0, 215, 215, 215, 215, 160])
    to_png = bytes(GENTLE if v == OUTSIDE else v for v in range(256))
    names = []
    for (x, y), tile in tiles.items():
        data = bytes(tile).translate(to_png)
        if not any(data):
            continue  # nothing to draw
        image = Image.frombytes("P", (256, 256), data)
        image.putpalette(palette)
        path = TILES / str(zoom) / str(x) / f"{y}.png"
        path.parent.mkdir(parents=True, exist_ok=True)
        image.save(path, transparency=alpha, optimize=True)
        names.append(f"{zoom}/{x}/{y}")
    return names


def main():
    zones = json.loads((SITE / "data" / "zones.json").read_text(encoding="utf-8"))["zones"]
    # Guidebook tours are skipped unless they set a slopeBox: shading all of them would take far longer and add many tiles.
    zones = [z for z in zones if z["kind"] != "tour" or z.get("slopeBox")]
    tiles, boxes = {}, []
    for z in zones:
        box = zone_box(z)
        started = time.time()
        k = math.cos(math.radians((box[1] + box[3]) / 2))
        step = GROUND_M / k  # Web Mercator units for GROUND_M on the ground
        margin = 2 * step
        x0, y1 = mx(box[0]) - margin, my(box[3]) + margin
        cols = math.ceil((mx(box[2]) + margin - x0) / step)
        rows = math.ceil((y1 - (my(box[1]) - margin)) / step)
        grid, filled = elevation_grid(z["state"], x0, y1, step, cols, rows)
        classes = classify(grid, cols, rows, GROUND_M)
        paint(tiles, classes, cols, rows, x0, y1, step, box)
        total = cols * rows
        missing = 100 * classes.count(NODATA) / total
        source = "NH GRANIT 2022" if z["state"] == "NH" else "USGS 3DEP"
        boxes.append({"slug": z["slug"], "box": box, "source": source})
        print(f"{z['slug']:22} {cols}x{rows}  no data {missing:.1f}%  USGS gap-fill {100 * filled / total:.1f}%"
              f"  35+ {100 * classes.count(4) / total:.1f}%  {time.time() - started:.0f}s", flush=True)

    shutil.rmtree(TILES, ignore_errors=True)
    names, level = [], tiles
    for zoom in range(MAXZOOM, MINZOOM - 1, -1):
        names += save(level, zoom)
        print(f"zoom {zoom}: {len(level)} tiles", flush=True)
        if zoom > MINZOOM:
            level = shrink(level)
    MANIFEST.write_text(json.dumps({"built": time.strftime("%Y-%m-%d"), "minzoom": MINZOOM, "maxzoom": MAXZOOM,
                                    "areas": boxes, "tiles": sorted(names)}, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {len(names)} tiles")


if __name__ == "__main__":
    main()
