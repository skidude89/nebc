# New England Backcountry (proof of concept)

An interactive guide to backcountry skiing in New England and New York: Granite Backcountry Alliance (GBA) zones, Catamount Trail Association (CTA) chapter zones in Vermont, CCC trails and guidebook tours. It's independent and not affiliated with GBA or CTA. **Not ready to publish:** see "Before this goes public" in [docs/DESIGN.md](docs/DESIGN.md).

## Run it
From this folder:

```powershell
python -m http.server 8765 --bind 127.0.0.1 --directory site
```

Then open http://localhost:8765. It needs an internet connection for map tiles, libraries, fonts, forecasts and drive times. It's a static site with no build step.

## Publish
The live site is at https://skidude89.github.io/nebc/. Every push to `main` publishes the `site/` folder as is, using [.github/workflows/pages.yml](.github/workflows/pages.yml). Rebuild and commit the data and tiles before you push.

## Rebuild the data
Edit `data/source/zones.json` (GBA entries), `data/source/cta_zones.json` (CTA zones) or `data/source/tours.json` (guidebook tours), then:

```powershell
python scripts/build_data.py
```

To rebuild the map's slope shading afterwards (several minutes):

```powershell
python scripts/build_slope.py
```

Rebuild it after changing a zone's pin or lines, or the pitch bands. A zone can set `slopeBox` (`[west, south, east, north]`) to widen its shaded area. The default is 1.5 km around its lines and pin, or 2 km around a pin with no lines. Guidebook tours get no shading unless they set `slopeBox`, which `tours.json` entries don’t pass through yet.

Both scripts need Python 3.10+ and Pillow. OpenStreetMap lines and elevation samples are cached in `data/cache/`. Delete the cache to fetch them again, which you should also do after changing the sampling settings.

Every zone and trail page ends with a Sources section with links. Each entry needs `gbaUrl`, `extraLinks` (CTA zones) or `links` (tours), or the build stops.

To add a zone, copy an entry. To map a trail, add `{"ids": [<OSM way id>], "name": "..."}` to its `osm` list.

## Add sketches from a GPX file
List the lines in the file:

```powershell
python scripts/import_gpx.py path/to/file.gpx --list
```

Then import them onto an entry that already exists, and rebuild the data:

```powershell
python scripts/import_gpx.py path/to/file.gpx --entry SLUG --url SOURCE_LINK --label "SOURCE NAME"
```

Add `--only "Name" "Other name"` to import some of the lines. They're drawn as unrated sketches and saved in `data/source/gpx_sketches.json`.

## Layout
| Path | What |
|---|---|
| `data/source/zones.json` | Hand-edited GBA zone facts |
| `data/source/tours.json` | Guidebook tour facts, update notes and links, plus book notes for entries already in `zones.json` |
| `data/source/cta_zones.json` | Hand-edited CTA chapter zone facts |
| `scripts/build_data.py` | Measures trail lines with USGS elevation data |
| `scripts/build_slope.py` | Builds slope tiles in `site/tiles/slope/` from NH GRANIT lidar (USGS in Maine, Vermont and gaps) |
| `site/js/ratings.js` | The pitch scale |
| `site/js/map.js` | Map style, slope shading, 3D terrain |
| `site/js/symbols.js` | Map markers, line styles and the legend |
| `site/js/services.js` | Forecasts, geocoding, drive times, daylight |
| `site/js/views.js` | Home, zone, trail, scale and source pages |
| `docs/DESIGN.md` | Design, rating standard, roadmap |

## Coverage
- 72 entries: 11 GBA glade zones, 11 CTA chapter zones in Vermont, 4 CCC trails and 46 tours from David Goodman’s *Best Backcountry Skiing in the Northeast* (2010). The book’s other 4 tours are the CCC and Pinkham entries, which carry book notes.
- 39 entries have mapped lines: 103 descent lines and 21 skin tracks. 21 of those entries are guidebook tours.
- Tour lines were matched to OpenStreetMap by trail name and location. Many cover only part of a tour, and no one has checked them against the book’s maps.
- Tour pins are mostly the book’s printed trailhead coordinates. Entries marked `approx` have a hand-estimated map pin and use the trailhead for drive times.
- Tour update notes were researched on 2026-11-30 from web search results. Not every parking line, description or link has been checked against a source.
- 6 GBA entries have no lines: West Side, Hypnosis, Page Hill, Ski Tow, PRKR MTN and Cooley-Jericho. (OpenStreetMap has two short unnamed lines near Ski Tow that we left out.)
- Baldface and Black & White have six descent lines with placeholder names. Our matching of OpenStreetMap lines to GBA zones is based on location and names, and GBA hasn't confirmed it.
- CTA zones are the 11 shown as active on CTA’s public map (read 2026-11-30). Skidoo and Twin Peaks lines are from OpenStreetMap. Brandon Gap, Willoughby and part of Dutch Hill are measured from Trail Finder files (`data/source/traced.json`). The six Braintree descent lines have placeholder names, and CTA hasn’t confirmed any match. Left out: Bolton (not CTA-managed), Kirby Ridge and Moose Haven (filed as “NOT IN USE” on the map, though the web page lists them), Section 19 and the Sterling Valley trails (no map points) and the Massachusetts zones.
- CTA’s Dover Town Forest and Horace Hill pages report both closed for the 2025 season (checked 2026-11-30). A zone with `closed: true` says so on its card.
- Remaining Trail Finder lines are drawn as unrated sketches. Trail Finder’s reuse terms aren’t confirmed. Get permission before publishing.
- Trail Finder accuracy checks (median gap): 1.8 m from OpenStreetMap at Willoughby, 3–4 m at Dutch Hill, 1–5 m from CTA’s Brandon Gap map for up tracks. Ski lines overlaid on CTA’s Brandon Gap and Twin Peaks maps matched by eye. That checks agreement between maps, not the ground.
- Brandon Gap descent lines have placeholder names. We rate pieces with at least 250 ft of vertical and an average of 8° or more.
- Found but not added: Ridgeline’s Far Away zone (on its 2022 Brandon Gap map) and NEKBC’s East Haven zone. Neither is on CTA’s zone map.
- No lines are field-checked. The steepest values (up to 51°, in Tuckerman Ravine) come from 200 ft stretches of elevation data under volunteer-drawn lines. Treat them with caution.
