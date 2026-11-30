"""Copy route sketches for unmapped entries out of a CalTopo GeoJSON export.

Run from the project root:  python scripts/import_sketches.py path/to/export.json
Writes data/source/sketches.json. Sketches are drawn on the map but never measured or rated.
"""
import json, pathlib, sys

OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "source" / "sketches.json"
SOURCE = "CalTopo map NH BC Skiing (caltopo.com/m/LA80)"

WANTED = {  # export title -> site entry, matched by name
    "Hypnosis": "hypnosis", "West side glade": "west-side", "Cooley Jericho": "cooley-jericho",
    "Ski tow glade": "ski-tow", "Tux": "tuckerman-ravine", "King Ravine": "king-ravine",
    "Great Gulf": "great-gulf", "Oakes Gulf": "oakes-gulf", "Mt. Garfield Trail": "mount-garfield",
    "Pemi Traverse w/Hale": "pemi-traverse", "Pemi Traverse 2/Twin Slide": "pemi-traverse",
}


def main(path):
    features = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))["features"]
    found, out = set(), {}
    for f in features:
        title, geometry = f["properties"].get("title"), f.get("geometry")
        if title not in WANTED:
            continue
        kind = geometry["type"]
        if kind not in ("LineString", "Polygon"):
            raise SystemExit(f"{title}: unexpected geometry {kind}")
        raw = geometry["coordinates"] if kind == "LineString" else geometry["coordinates"][0]
        line = [[round(float(c[0]), 6), round(float(c[1]), 6)] for c in raw]
        out.setdefault(WANTED[title], []).append(
            {"name": title, "shape": "route" if kind == "LineString" else "area", "line": line})
        found.add(title)
    if missing := set(WANTED) - found:
        raise SystemExit(f"not in export: {sorted(missing)}")
    OUT.write_text(json.dumps({"source": SOURCE, "entries": out}, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {len(found)} sketches for {len(out)} entries")


if __name__ == "__main__":
    main(sys.argv[1])
