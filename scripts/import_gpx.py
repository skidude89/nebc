"""Add route sketches from a GPX file to one entry on the site.

Run from the project root:
  python scripts/import_gpx.py file.gpx --list
  python scripts/import_gpx.py file.gpx --entry SLUG --url SOURCE_LINK --label "SOURCE NAME" [--only NAME ...]

Writes data/source/gpx_sketches.json. Run scripts/build_data.py afterwards. Importing again with the
same entry and source link replaces what that link added before; everything else is kept.
Each track segment and each route becomes its own line. Waypoints, elevations and times are ignored.
Sketches are drawn on the map but never measured or rated.
"""
import argparse, json, pathlib, xml.etree.ElementTree as ET

OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "source" / "gpx_sketches.json"


def local(element):
    return element.tag.rsplit("}", 1)[-1]  # GPX 1.0 and 1.1 use different namespaces


def children(element, name):
    return [c for c in element if local(c) == name]


def read_lines(path):
    """[(name, [[lon, lat], ...]), ...] for every track segment and route in the file."""
    try:
        root = ET.parse(path).getroot()
    except ET.ParseError as e:
        raise SystemExit(f"{path}: not readable XML ({e})")
    if local(root) != "gpx":
        raise SystemExit(f"{path}: not a GPX file")
    out = []
    for kind, word in (("trk", "Track"), ("rte", "Route")):
        for n, item in enumerate(children(root, kind), 1):
            title = next((c.text.strip() for c in children(item, "name") if c.text and c.text.strip()),
                         f"{word} {n}")
            # Segments stay separate so a gap is never drawn as a straight line.
            parts = ([children(s, "trkpt") for s in children(item, "trkseg")] if kind == "trk"
                     else [children(item, "rtept")])
            for points in parts:
                if len(points) < 2:
                    continue
                try:
                    line = [[round(float(p.get("lon")), 6), round(float(p.get("lat")), 6)] for p in points]
                except (TypeError, ValueError):
                    raise SystemExit(f"{title}: a point has a missing or bad lat/lon")
                if not all(-180 <= x <= 180 and -90 <= y <= 90 for x, y in line):
                    raise SystemExit(f"{title}: a point is outside the valid lat/lon range")
                out.append((title, line))
    if not out:
        raise SystemExit(f"{path}: no tracks or routes with at least two points (waypoints aren't imported)")
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("gpx")
    ap.add_argument("--list", action="store_true", help="show the lines in the file and write nothing")
    ap.add_argument("--entry", help="slug of the zone or tour to draw them on")
    ap.add_argument("--url", help="link shown in the entry's Sources section")
    ap.add_argument("--label", help="name shown for that link")
    ap.add_argument("--only", nargs="+", metavar="NAME", help="import only lines with these names")
    args = ap.parse_args(argv)

    lines = read_lines(args.gpx)
    if args.list:
        for name, line in lines:
            print(f"{name}  ({len(line)} points, starts at {line[0][1]}, {line[0][0]})")
        return
    if not (args.entry and args.url and args.label):
        ap.error("--entry, --url and --label are required unless you use --list")
    if not args.url.startswith(("https://", "http://")):
        ap.error("--url must start with https:// or http://")
    if args.only:
        if missing := set(args.only) - {name for name, _ in lines}:
            raise SystemExit(f"not in the file: {sorted(missing)}")
        lines = [(name, line) for name, line in lines if name in args.only]

    data = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {"entries": {}}
    kept = [s for s in data["entries"].get(args.entry, []) if s["source"]["url"] != args.url]
    source = {"url": args.url, "label": args.label}
    data["entries"][args.entry] = kept + [
        {"name": name, "shape": "route", "line": line, "source": source} for name, line in lines]
    OUT.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {len(lines)} sketches to {args.entry}. Now run: python scripts/build_data.py")


if __name__ == "__main__":
    main()
