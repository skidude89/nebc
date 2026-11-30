"""Build site/data/zones.json from curated zone and tour facts + OpenStreetMap lines + USGS 3DEP elevation.

Run from the project root:  python scripts/build_data.py
Needs Pillow. OSM geometry and elevation samples are cached in data/cache/ so reruns are offline.
Delete the cache to refresh.
"""
import hashlib, io, json, math, pathlib, time, urllib.parse, urllib.request

from PIL import Image  # pip install pillow

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "source" / "zones.json"
CACHE = ROOT / "data" / "cache"
TOURS = ROOT / "data" / "source" / "tours.json"
CTA = ROOT / "data" / "source" / "cta_zones.json"
SKETCHES = ROOT / "data" / "source" / "sketches.json"
TRACED = ROOT / "data" / "source" / "traced.json"
GPX_SKETCHES = ROOT / "data" / "source" / "gpx_sketches.json"
CALTOPO = {"url": "https://caltopo.com/m/LA80", "label": "CalTopo map NH BC Skiing"}
OUT = ROOT / "site" / "data" / "zones.json"

OVERPASS = "https://overpass.private.coffee/api/interpreter"
DEM = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage"
UA = {"User-Agent": "ski-map-prototype/0.1"}

STEP_M = 10          # spacing of samples along each line
WINDOW_M = 60        # length of the "sustained pitch" window (about 200 ft)
TERRAIN_M = 12       # half-width of the stencil used for terrain slope and aspect
FT = 3.28084
PIXEL_M = 3          # target elevation raster resolution
MAX_PX = 2000


def post(url, data, tries=4):
    body = urllib.parse.urlencode(data).encode()
    for n in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=body, headers=UA), timeout=120) as r:
                out = json.load(r)
            if "error" in out:
                raise RuntimeError(out["error"])
            return out
        except Exception as e:
            if n == tries - 1:
                raise
            print("  retry:", e)
            time.sleep(5 * (n + 1))


def cached(name, fn):
    path = CACHE / name
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    value = fn()
    CACHE.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value), encoding="utf-8")
    return value


def fetch_ways(ids):
    q = f"[out:json][timeout:90];way(id:{','.join(map(str, ids))});out tags geom;"
    return {str(e["id"]): [[p["lat"], p["lon"]] for p in e["geometry"]]
            for e in post(OVERPASS, {"data": q})["elements"]}


# ---- geometry -------------------------------------------------------------
def metres(a, b):
    k = math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot((b[0] - a[0]) * 111_195, (b[1] - a[1]) * 111_195 * k)


def stitch(segments):
    """Join the OSM ways that make up one trail, matching nearest endpoints."""
    segs = [list(s) for s in segments]
    line = segs.pop(0)
    while segs:
        best = None
        for i, s in enumerate(segs):
            for flip in (False, True):
                t = s[::-1] if flip else s
                for at_end in (True, False):
                    d = metres(line[-1], t[0]) if at_end else metres(t[-1], line[0])
                    if best is None or d < best[0]:
                        best = (d, i, t, at_end)
        _, i, t, at_end = best
        line = line + t if at_end else t + line
        segs.pop(i)
    return line


def densify(line, step):
    out = [line[0]]
    for a, b in zip(line, line[1:]):
        n = max(1, math.ceil(metres(a, b) / step))
        out += [[a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n] for i in range(1, n + 1)]
    return out


# ---- elevation ------------------------------------------------------------
def elevations(points, tries=4):
    """Elevation in metres for each [lat, lon], in order.

    Fetches one small elevation raster covering the points (about 3 m pixels)
    and samples it bilinearly. Much faster than asking point by point.
    """
    pad = 0.0005
    south, north = min(p[0] for p in points) - pad, max(p[0] for p in points) + pad
    west, east = min(p[1] for p in points) - pad, max(p[1] for p in points) + pad
    k = math.cos(math.radians((south + north) / 2))
    wide, high = (east - west) * 111_195 * k, (north - south) * 111_195
    res = max(PIXEL_M, wide / MAX_PX, high / MAX_PX)
    cols, rows = math.ceil(wide / res), math.ceil(high / res)
    # Keep pixels square in degrees so the service doesn't silently widen the box.
    deg = max((east - west) / cols, (north - south) / rows)
    east, south = west + deg * cols, north - deg * rows
    query = urllib.parse.urlencode({
        "bbox": f"{west},{south},{east},{north}", "bboxSR": 4326, "imageSR": 4326, "size": f"{cols},{rows}",
        "format": "tiff", "pixelType": "F32", "interpolation": "RSP_BilinearInterpolation", "f": "image"})
    for n in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(f"{DEM}?{query}", headers=UA), timeout=180) as r:
                image = Image.open(io.BytesIO(r.read()))
            image.load()
            if image.size != (cols, rows):
                raise RuntimeError(f"asked for {cols}x{rows}, got {image.size}")
            break
        except Exception as e:
            if n == tries - 1:
                raise
            print("  retry:", e)
            time.sleep(5 * (n + 1))
    px = image.load()

    def sample(p):
        x = (p[1] - west) / deg - 0.5
        y = (north - p[0]) / deg - 0.5
        x0, y0 = int(x), int(y)
        fx, fy = x - x0, y - y0
        a, b, c, d = px[x0, y0], px[x0 + 1, y0], px[x0, y0 + 1], px[x0 + 1, y0 + 1]
        value = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
        if not -100 < value < 2500:  # New England is 0 to 1,917 m; anything else is a no-data pixel
            raise RuntimeError(f"no elevation data at {p}")
        return value

    return [sample(p) for p in points]


def stencil(p):
    dlat = TERRAIN_M / 111_195
    dlon = dlat / math.cos(math.radians(p[0]))
    return [p, [p[0] + dlat, p[1]], [p[0] - dlat, p[1]], [p[0], p[1] + dlon], [p[0], p[1] - dlon]]


SECTORS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]


def sector(bearing):
    return SECTORS[int((bearing + 22.5) // 45) % 8]


def analyse(slug, trail, ways):
    line = stitch([ways[str(i)] for i in trail["ids"]])
    pts = densify(line, STEP_M)
    grid = [q for p in pts for q in stencil(p)]
    key = f"elev_{slug}_{'_'.join(map(str, trail['ids']))}.json"
    z = cached(key, lambda: elevations(grid))
    centre = z[0::5]
    # Orient the line from high to low, which is the direction it is skied.
    quads = [z[i * 5:i * 5 + 5] for i in range(len(pts))]
    if centre[0] < centre[-1]:
        pts, centre, quads = pts[::-1], centre[::-1], quads[::-1]

    dist = [0.0]
    for a, b in zip(pts, pts[1:]):
        dist.append(dist[-1] + metres(a, b))
    length = dist[-1]

    def pitch(i, j):
        run = dist[j] - dist[i]
        return math.degrees(math.atan(abs(centre[i] - centre[j]) / run)) if run else 0.0

    # Steepest sustained pitch: largest drop-only gradient over any WINDOW_M stretch.
    steepest, j = 0.0, 0
    for i in range(len(pts)):
        while j < len(pts) - 1 and dist[j] - dist[i] < WINDOW_M:
            j += 1
        if dist[j] - dist[i] >= WINDOW_M and centre[i] > centre[j]:
            steepest = max(steepest, pitch(i, j))
    if length < WINDOW_M:
        steepest = pitch(0, len(pts) - 1)

    aspect = {s: 0 for s in SECTORS}
    slopes, vx, vy = [], 0.0, 0.0
    for c, north, south, east, west in quads:
        gx = (east - west) / (2 * TERRAIN_M)
        gy = (north - south) / (2 * TERRAIN_M)
        slope = math.degrees(math.atan(math.hypot(gx, gy)))
        slopes.append(slope)
        if slope >= 5:  # aspect is meaningless on near-flat ground
            bearing = math.degrees(math.atan2(-gx, -gy)) % 360  # direction the slope faces (downhill)
            aspect[sector(bearing)] += 1
            vx += math.sin(math.radians(bearing))
            vy += math.cos(math.radians(bearing))
    total = sum(aspect.values()) or 1
    ordered = sorted(slopes)

    # Elevation profile and the terrain slope under it, thinned for drawing.
    keep = list(range(0, len(pts), max(1, len(pts) // 120)))
    if keep[-1] != len(pts) - 1:
        keep.append(len(pts) - 1)

    return {
        "line": [[round(p[1], 6), round(p[0], 6)] for p in pts[::2] + ([pts[-1]] if len(pts) % 2 == 0 else [])],
        "top": round(max(centre) * FT),
        "base": round(min(centre) * FT),
        "vertical": round((max(centre) - min(centre)) * FT),
        "miles": round(length / 1609.344, 2),
        "avgPitch": round(math.degrees(math.atan((centre[0] - centre[-1]) / length)), 1),
        "maxPitch": round(steepest, 1),
        "terrainP90": round(ordered[int(0.9 * (len(ordered) - 1))], 1),
        "share30": round(100 * sum(s >= 30 for s in slopes) / len(slopes)),
        "aspect": {k: round(100 * v / total) for k, v in aspect.items()},
        "faces": sector(math.degrees(math.atan2(vx, vy)) % 360) if (vx or vy) else None,
        "profile": [[round(dist[i] / 1609.344, 3), round(centre[i] * FT), round(slopes[i], 1)] for i in keep],
    }


def slugify(text):
    return "-".join("".join(c if c.isalnum() else " " for c in text.lower().replace("'", "")).split())


ABILITY = [  # our reading of the book's difficulty words, for the ability filter
    ("mountaineering", ["expert"]),
    ("most difficult", ["advanced", "expert"]),
    ("more difficult", ["intermediate", "advanced"]),
    ("moderate", ["beginner", "intermediate"]),
]


def tour_zone(t, checked):
    """Turn a compact entry from tours.json into the same shape as a GBA zone."""
    words = t["difficulty"].lower()
    ability = t.get("ability") or next(a for key, a in ABILITY if key in words)
    alerts = [{"level": "avalanche", "text": t["avy"]}] if t.get("avy") else []
    alerts += [{"level": level, "text": text} for level, text in t["alerts"]]
    z = {
        "slug": t["slug"], "name": t["name"], "kind": "tour", "town": t["town"], "state": t["state"],
        "subregion": t["region"], "whiteMountains": t.get("wm", False),
        "mwac": t.get("mwac", "check") if t.get("wm") else None,
        "pin": t["pin"], "approxPin": t.get("approx", False), "tagline": t["tagline"], "description": t["description"],
        "published": {"base": t["base"], "top": t["top"], "vertical": t["vertical"], "tour": t["length"],
                      "ability": ability, "aspectNote": t.get("aspect")},
        "parking": t["parking"], "access": t["access"], "alerts": alerts, "gbaUrl": None, "avenzaUrl": None,
        "extraLinks": [{"label": label, "url": url} for label, url in t["links"]],
        "book": {"n": t["n"], "page": t["page"], "length": t["length"], "difficulty": t["difficulty"]},
        "updates": t["updates"], "checked": checked, "osm": t.get("osm", []), "knownTrails": [],
    }
    if "drive" in t:
        z["drive"] = t["drive"]
    if t.get("ratingCaveat"):
        z["ratingCaveat"] = t["ratingCaveat"]
    return z


def load_zones():
    zones = json.loads(SRC.read_text(encoding="utf-8"))
    book = json.loads(TOURS.read_text(encoding="utf-8"))
    for z in zones:
        if z["slug"] in book["bookNotes"]:
            z["book"] = book["bookNotes"][z["slug"]]
    zones += [tour_zone(t, book["checked"]) for t in book["tours"]]
    zones += json.loads(CTA.read_text(encoding="utf-8"))
    slugs = [z["slug"] for z in zones]
    if len(set(slugs)) != len(slugs):
        raise SystemExit("duplicate slug in zones.json / tours.json / cta_zones.json")
    # Each zone and trail page shows a Sources section, which needs a link about that place.
    if bare := [z["slug"] for z in zones if not (z.get("gbaUrl") or z.get("extraLinks"))]:
        raise SystemExit(f"no source link (gbaUrl, or links for a tour) for: {bare}")
    return zones


def load_sketches(slugs):
    """Sketches by entry from both importers, each carrying the source it is credited to."""
    out = {}
    for path, default in ((SKETCHES, CALTOPO), (GPX_SKETCHES, None)):
        if not path.exists():
            continue
        entries = json.loads(path.read_text(encoding="utf-8"))["entries"]
        if unknown := set(entries) - slugs:
            raise SystemExit(f"{path.name} names unknown entries: {sorted(unknown)}")
        for slug, items in entries.items():
            out.setdefault(slug, []).extend({"source": default, **s} for s in items)
    return out


def add_traced(zones, ways):
    """Measured lines that come from a published trail file instead of OpenStreetMap."""
    traced = json.loads(TRACED.read_text(encoding="utf-8")) if TRACED.exists() else {}
    if unknown := set(traced) - {z["slug"] for z in zones}:
        raise SystemExit(f"{TRACED.name} names unknown entries: {sorted(unknown)}")
    for z in zones:
        for t in traced.get(z["slug"], []):
            ids = []
            for part in t["parts"]:
                # Keyed by shape, so a changed line never reuses cached elevations.
                key = "tr" + hashlib.sha1(json.dumps(part).encode()).hexdigest()[:10]
                ways[key] = part
                ids.append(key)
            z["osm"].append({"ids": ids, "name": t["name"], "role": t["role"], "unnamed": t["unnamed"], "source": t["source"]})


def main():
    zones = load_zones()
    ids = sorted({i for z in zones for t in z["osm"] for i in t["ids"]})
    ways = cached("osm_ways.json", lambda: fetch_ways(ids))
    missing = [i for i in ids if str(i) not in ways]
    if missing:
        ways.update(fetch_ways(missing))
        (CACHE / "osm_ways.json").write_text(json.dumps(ways), encoding="utf-8")
        if any(str(i) not in ways for i in missing):
            raise SystemExit(f"OpenStreetMap didn't return some ways: {missing}")

    add_traced(zones, ways)

    # One request per pin: the pins are too far apart to share a raster.
    pins = cached("pin_elev.json", dict)
    new = [z for z in zones if z["slug"] not in pins]
    for z in new:
        print("pin elevation:", z["slug"])
        pins[z["slug"]] = elevations([z["pin"]])[0]
    if new:
        (CACHE / "pin_elev.json").write_text(json.dumps(pins), encoding="utf-8")

    sketches = load_sketches({z["slug"] for z in zones})

    for z in zones:
        # Drawn only: sketches are too rough to measure or rate.
        z["sketches"] = sketches.get(z["slug"], [])
        z["pinElevation"] = round(pins[z["slug"]] * FT)
        trails = []
        for t in z.pop("osm"):
            print(z["slug"], "-", t["name"])
            stats = analyse(z["slug"], t, ways)
            trails.append({"slug": slugify(t["name"]), "name": t["name"], "role": t.get("role", "down"),
                           "unnamed": t.get("unnamed", False), "mapperDifficulty": t.get("mapperDifficulty"),
                           "osmIds": [] if t.get("source") else t["ids"], "source": t.get("source"), **stats})
        z["trails"] = trails

        down = [t for t in trails if t["role"] == "down"]
        z["measured"] = None
        if down:
            aspect = {s: 0.0 for s in SECTORS}
            miles = sum(t["miles"] for t in down)
            for t in down:
                for s in SECTORS:
                    aspect[s] += t["aspect"][s] * t["miles"] / miles
            z["measured"] = {
                "base": min(t["base"] for t in down),
                "top": max(t["top"] for t in down),
                "aspect": {s: round(v) for s, v in aspect.items()},
                "maxPitch": max(t["maxPitch"] for t in down),
                "minPitch": min(t["maxPitch"] for t in down),
                "share30": round(sum(t["share30"] * t["miles"] for t in down) / miles),
                "lines": len(down),
            }

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"built": time.strftime("%Y-%m-%d"), "zones": zones}, separators=(",", ":")),
                   encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)}: {len(zones)} zones, {sum(len(z['trails']) for z in zones)} lines")


if __name__ == "__main__":
    main()
