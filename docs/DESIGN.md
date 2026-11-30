# New England Backcountry: design

## Who it's for
Someone deciding **where to ski today**, often early in the morning and on a phone. In order, they need to know how far each zone is, what the weather is doing there, whether the terrain suits their group, what could hurt them and where to park.

## Look: a modern 1970s ski lodge
One idea per surface, so the retro feel doesn't turn into costume.

| Surface | Reference | Where it shows up |
|---|---|---|
| Walnut plank | Lodge panelling | Header and footer |
| Parka stripe | Three-stripe ski jackets | The rule under the header |
| Printed trail map | Hand-printed topo posters | The custom map style, which is the centrepiece |
| Enamel pin | Ski-area lapel pins | Map markers (see Map symbols) |
| Letter board | The lodge conditions board | The 48-hour forecast totals |
| Arched card | Routed wooden signs | Cards, panels and the zone masthead |

**Colour.** Walnut `#2B1A10`, spruce `#1F4A3D`, tomato `#B8402A`, pumpkin `#E4761F`, mustard `#EBAA2B`, wool `#E8D5AC`, snow `#FBF5E6`, sky `#8DB6C0`. Tomato is also the avalanche colour. Sky marks forecast snow.

**Type.** Fraunces at its soft, heavy setting (a Cooper Black relative) for headings and numbers. Jost (a Futura relative) for everything else.

**Rules.** Sentence case. No decorative motion. Safety content is never styled as decoration. Unknowns are shown as unknown.

## Map symbols
`site/js/symbols.js` defines the markers and line styles, and both the map and its legend draw from it. Add or change a symbol there.

- **Marker shape is the kind of place:** circle for a GBA glade, square for a CCC trail, hexagon for a guidebook tour, pentagon for a CTA chapter zone, dashed circle with a question mark for an unconfirmed listing. A house marks your starting point.
- **Marker and descent-line colour is pitch:** the pitch scale below, with brown for not yet rated. A marker takes its steepest mapped line.
- **Line pattern is the kind of line:** solid for descents, long cased dashes for skin tracks, purple dots for rough sketches, faint thin dashes for other paths, and long uncased dashes for the edge of slope shading.
- Each map's legend lists the markers and lines for that map. It starts open on large maps. The slope-shading key and its warning stay separate and show whenever shading is on.

## Structure
```
Home: map + finder
 ├─ starting address → drive time to each zone
 ├─ sort: drive, forecast snow (48 h), vertical, north–south, name
 ├─ filter: ability, max drive, state, hide posted avalanche warnings
 └─ cards: vertical, aspect, pitch range, today's forecast, warnings
Zone  #/zone/<zone>
 ├─ masthead + map (slope angle, 3D terrain)
 ├─ warnings, then base / top / vertical / aspect / outing / drive
 ├─ description, live NWS forecast, forecast links
 ├─ pitch range and aspect rose, avalanche information, parking and directions,
 │  daylight, GBA and map links, emergency note
 └─ trail table, skin tracks, nearby zones
Trail #/zone/<zone>/<trail>
 └─ rating, stats, elevation profile linked to the map, aspect rose, ground angle, provenance
Pitch scale  #/scale
Sources and gaps  #/about
```

## The pitch standard
A descent line is rated by its **steepest sustained pitch**: the steepest 60 m (about 200 ft) stretch along it.

| Level | Name | Angle |
|---|---|---|
| 1 | Mellow | under 15° |
| 2 | Moderate | 15° to under 22° |
| 3 | Steep | 22° to under 28° |
| 4 | Very steep | 28° to under 35° |
| 5 | Extreme | 35° and up |

- Bands live in `site/js/ratings.js` and drive badges, map lines, profiles and slope shading. Rebuild the slope tiles after changing them.
- **Map slope shading** is pre-built (`scripts/build_slope.py`): NH GRANIT 2022 lidar in New Hampshire, USGS 3DEP in Maine, Vermont and gaps, a 2 m grid, slope over 4 m. It exists only in dashed boxes around each zone. Zoomed-out levels keep the second-steepest of each 2×2 block so steep ground isn't averaged away.
- **Why 4 m.** It shows more ledges and gullies than 12 m. It's also busier, and in the Baldface test NH and USGS agreed less at 4 m (84% of cells in the same band) than at 12 m (93%). It isn't field-checked.
- Ratings and ground-angle figures measure over longer distances (60 m and about 24 m), so the map can look steeper.
- The old shading, from 13.7 m tiles, put 58% of the ground that 4 m lidar showed at 28° or more below 28° at Baldface. It was removed. See `docs/baldface-slope-test.png`.
- Badges use bar count and a word as well as colour.
- Displayed angles are rounded **down**, so a number never contradicts its band.
- **These thresholds are a proposal.** They aren't an industry standard, and the resort comparisons are rough. Have experienced local skiers calibrate them.
- It is not an avalanche rating. The site reports separately the share of ground under each line that is 30° or steeper.
- Along-line pitch understates the ground a traverse crosses. That is why trail pages also show ground angle.
- Where mapped lines are known to miss terrain, `ratingCaveat` shows a warning on the card, zone and trail pages. Without it, Baldface would read as "Mellow to Moderate".

## Data model
`data/source/zones.json` is edited by hand. `scripts/build_data.py` adds measurements and writes `site/data/zones.json`.

- **Zone:** identity, `kind`, location (`pin`, optional `drive` override), prose, `published` facts from GBA, parking, access, `alerts`, `whiteMountains`, `mwac` (`area`, `check` or none), links, OSM way IDs, `knownTrails`, `ratingCaveat`.
- **Trail (generated):** geometry, top, base, vertical, length, average and steepest pitch, 90th-percentile ground angle, share at 30° or more, aspect histogram, profile.

Published and measured numbers are never blended. Each elevation figure on a zone page says which it is.

## Forecast
The zone page shows, in this order: warnings, 48-hour totals, an hourly chart and a day-by-day outlook with the written forecast. `site/js/wxdata.js` does the numbers and `site/js/wxview.js` draws them.

- **Warnings** come from the next 48 hours: rain; freezing rain or sleet; a thaw (35° or more) followed by a freeze (28° or less); gusts of 35 mph or more. They describe the forecast and never say whether it's safe to go. Home cards show them as short tags. **The thresholds are a proposal.**
- **Missing is not zero.** NWS amounts usually stop after about three days. A total shows a dash unless the data covers the whole period.
- **Water** is total precipitation, melted. NWS doesn't report rain separately from snow's water.
- The page gives the elevation of the NWS forecast square, which can differ from the pin's.
- **Refresh:** each visitor's browser fetches from NWS. There's no server job. While a page is visible it checks every minute, and again on return or reconnect. It refetches after 30 minutes and redraws on new data or a new hour. Failed or partial fetches wait 2 minutes. If a refresh fails, the last full forecast stays, labelled with when it loaded, for up to 6 hours.

## Forecast and avalanche links
| Link | Shown for |
|---|---|
| weather.gov point forecast and live NWS forecast | All zones, at the map pin |
| Mount Washington Observatory Higher Summits Forecast | NH zones flagged White Mountains |
| NWS Burlington Higher Summits Forecast | Vermont entries |
| Mount Washington Avalanche Center | White Mountains zones |

MWAC's forecast-area page gives the area's size, but the text we fetched doesn't name which terrain is inside. So only the two Presidential Range trails say "read the forecast". Other White Mountains zones tell the reader to check the area map and treat the forecast as regional context if the zone is outside it. **Confirm each zone against the MWAC map and update `mwac`.** Which zones count as "White Mountains" was also a judgement call.

## Dream-big roadmap
**Make the data trustworthy first**
1. Ask GBA for permission and their GIS layers. That would replace the OpenStreetMap lines, fill the seven zones with none, and add names, glade boundaries and parking points.
2. Field-check pins, parking and ratings. Add a "last verified" date to each zone.
3. Add glade polygons so pitch and aspect describe the whole zone, not single lines.

**Answer "where should I go today?"**

4. Observed snow: nearby station snow depth, 24 h, 72 h and 7-day totals, and a rain and thaw-freeze history. Forecast snow alone can't tell you whether there's a base.
5. Show MWAC danger ratings inline, if MWAC offers a feed and agrees.
6. Skier condition reports with date, aspect and elevation.
7. A morning board that ranks zones by drive, new snow, base, wind and temperature, with its reasons visible. It should never rank safety.
8. Forecasts at base and summit elevations, with wind loading by aspect.

**Experience**

9. Offline use as an installable app, with cached zone pages and map tiles, plus GPX export.
10. Illustrated hand-drawn panorama maps for flagship zones, in the old resort-map style. Commission an artist.
11. Winter satellite layer, sun and shade by hour, cell coverage reports.
12. More networks: other Vermont, Maine and Massachusetts organisations, and more CCC trails.

## Before this goes public
- **Catamount Trail Association.** CTA zone text is summarised in our own words from its pages and zone maps, and pins and parking points come from its public map. Ask CTA and its chapters before publishing.
- **Guidebook.** The tour entries take their facts from David Goodman’s book (AMC Books, 2010), summarised in our own words. Talk to the author and publisher before publishing, and keep the book itself out of `site/`.
- **Permission.** Zone text is summarised in our own words from GBA's site, and pins come from its public map. Talk to GBA before publishing, especially about sensitive private-land access.
- **Services.** Nominatim and the OSRM demo server aren't meant for production traffic. OpenFreeMap and the elevation tiles are third-party too. Choose a routing and geocoding provider with winter-aware times and an acceptable privacy policy.
- **Attribution and licence.** OpenStreetMap data is ODbL. Keep the credit and check share-alike obligations. The NH GRANIT lidar service lists no copyright text, so confirm its reuse terms.
- **Safety and liability.** Get legal review of the disclaimers.
- **Self-host** the map libraries and fonts.
