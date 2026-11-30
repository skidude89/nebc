// A hand-styled "printed trail map" built from open vector tiles and elevation tiles.
import { RATINGS, ratingFor } from './ratings.js';
import { INK, CASING, KINDS, LINES, markerSvg, homeSvg, legendHtml } from './symbols.js';

const DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const FONT = ['Noto Sans Regular'];
const BOLD = ['Noto Sans Bold'];
const ITALIC = ['Noto Sans Italic'];
const PAPER = '#F1E6CA';

export const mapAvailable = () => Boolean(window.maplibregl && window.mlcontour);

let demSource;
function setup() {
  if (demSource) return;
  demSource = new mlcontour.DemSource({ url: DEM_URL, encoding: 'terrarium', maxzoom: 13, worker: true });
  demSource.setupMaplibre(maplibregl);
  maplibregl.addProtocol('slope', slopeTile);
}

// Slope tiles are pre-built by scripts/build_slope.py and only exist around each zone.
let slopeInfo;
const slopeManifest = () => (slopeInfo ??= fetch('data/slope.json')
  .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then((m) => ({ ...m, have: new Set(m.tiles) }))
  .catch((err) => { slopeInfo = undefined; throw err; }));

let blank;
const blankTile = () => (blank ??= new OffscreenCanvas(256, 256));

async function slopeTile(params, abort) {
  const key = params.url.replace('slope://', '');
  const { have } = await slopeManifest();
  if (!have.has(key)) {
    const canvas = blankTile();
    canvas.getContext('2d');
    return { data: await (await canvas.convertToBlob()).arrayBuffer() };
  }
  const res = await fetch(`tiles/slope/${key}.png`, { signal: abort.signal });
  if (!res.ok) throw new Error(`slope tile ${res.status}`);
  return { data: await res.arrayBuffer() };
}

/** Dashed outlines of the shaded areas, so unshaded ground outside isn't read as gentle. */
function areaFeatures(areas) {
  return {
    type: 'FeatureCollection',
    features: areas.map(({ box: [w, s, e, n] }) => ({
      type: 'Feature', properties: {},
      geometry: { type: 'LineString', coordinates: [[w, s], [e, s], [e, n], [w, n], [w, s]] },
    })),
  };
}

function style() {
  const road = (classes) => ['match', ['get', 'class'], classes, true, false];
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      dem: { type: 'raster-dem', tiles: [demSource.sharedDemProtocolUrl], encoding: 'terrarium', tileSize: 256, maxzoom: 13,
             attribution: 'Elevation: <a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles</a>' },
      terrain3d: { type: 'raster-dem', tiles: [demSource.sharedDemProtocolUrl], encoding: 'terrarium', tileSize: 256, maxzoom: 13 },
      slope: { type: 'raster', tiles: ['slope://{z}/{x}/{y}'], tileSize: 256, minzoom: 13, maxzoom: 16,
               attribution: 'Slope: NH GRANIT, USGS 3DEP' },
      'slope-areas': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      contours: { type: 'vector', maxzoom: 15, tiles: [demSource.contourProtocolUrl({
        multiplier: 3.28084, elevationKey: 'ele', levelKey: 'level', contourLayer: 'contours',
        thresholds: { 10: [500, 2000], 11: [200, 1000], 12: [100, 500], 14: [40, 200] } })] },
    },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': PAPER } },
      { id: 'wood', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'wood'],
        paint: { 'fill-color': '#8FA47A', 'fill-opacity': 0.55 } },
      { id: 'shade', type: 'hillshade', source: 'dem', paint: {
        'hillshade-shadow-color': '#3D4F63', 'hillshade-highlight-color': '#FFF8E4', 'hillshade-accent-color': '#5A3A22',
        'hillshade-exaggeration': 0.5, 'hillshade-illumination-direction': 315 } },
      { id: 'slope', type: 'raster', source: 'slope', layout: { visibility: 'none' },
        paint: { 'raster-opacity': 0.72, 'raster-resampling': 'nearest' } },
      { id: 'contour', type: 'line', source: 'contours', 'source-layer': 'contours',
        paint: { 'line-color': '#7A4E2D', 'line-opacity': ['match', ['get', 'level'], 1, 0.55, 0.28],
                 'line-width': ['match', ['get', 'level'], 1, 1.1, 0.6] } },
      { id: 'contour-label', type: 'symbol', source: 'contours', 'source-layer': 'contours', minzoom: 12,
        filter: ['>', ['get', 'level'], 0],
        layout: { 'symbol-placement': 'line', 'text-field': ['concat', ['number-format', ['get', 'ele'], {}], ' ft'], 'text-font': FONT, 'text-size': 10 },
        paint: { 'text-color': '#6A4126', 'text-halo-color': PAPER, 'text-halo-width': 1.4 } },
      { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': '#8DB6C0' } },
      { id: 'river', type: 'line', source: 'omt', 'source-layer': 'waterway', paint: { 'line-color': '#6F9FAD', 'line-width': 1 } },
      { id: 'state', type: 'line', source: 'omt', 'source-layer': 'boundary', filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]],
        paint: { 'line-color': INK, 'line-opacity': 0.5, 'line-dasharray': [4, 2, 1, 2], 'line-width': 1.2 } },
      { id: 'path', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 12, filter: road(['path', 'track']),
        paint: { 'line-color': LINES.path.color, 'line-opacity': LINES.path.opacity, 'line-dasharray': LINES.path.dash, 'line-width': LINES.path.width } },
      { id: 'road-minor', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 10, filter: road(['minor', 'service', 'tertiary']),
        paint: { 'line-color': '#FFFBEF', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 15, 4] } },
      { id: 'road-case', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: road(['motorway', 'trunk', 'primary', 'secondary']),
        layout: { 'line-cap': 'round' }, paint: { 'line-color': INK, 'line-opacity': 0.55, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.2, 14, 7] } },
      { id: 'road-major', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: road(['motorway', 'trunk', 'primary', 'secondary']),
        layout: { 'line-cap': 'round' }, paint: { 'line-color': '#F6C66A', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.5, 14, 4.5] } },
      { id: 'slope-areas', type: 'line', source: 'slope-areas', layout: { visibility: 'none' },
        paint: { 'line-color': LINES.slopeArea.color, 'line-width': LINES.slopeArea.width, 'line-dasharray': LINES.slopeArea.dash } },
      { id: 'peak', type: 'symbol', source: 'omt', 'source-layer': 'mountain_peak', minzoom: 10,
        layout: { 'text-field': ['format', '▲\n', { 'font-scale': 0.8 }, ['coalesce', ['get', 'name:en'], ['get', 'name']], {}], 'text-font': ITALIC, 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, -0.6] },
        paint: { 'text-color': INK, 'text-halo-color': PAPER, 'text-halo-width': 1.4 } },
      { id: 'town', type: 'symbol', source: 'omt', 'source-layer': 'place', filter: ['match', ['get', 'class'], ['city', 'town', 'village'], true, false],
        layout: { 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': BOLD,
                  'text-size': ['match', ['get', 'class'], 'city', 15, 'town', 12.5, 11] },
        paint: { 'text-color': '#5B3A25', 'text-halo-color': PAPER, 'text-halo-width': 1.6 } },
    ],
  };
}

export function createMap(el, opts = {}) {
  if (!mapAvailable()) {
    el.innerHTML = '<p class="map-error">The map library didn’t load. Check your connection and reload. The zone list and pages still work.</p>';
    return null;
  }
  setup();
  const { legend: legendContent, cooperative, ...mapOpts } = opts;
  let map;
  try {
    map = new maplibregl.Map({
      container: el, style: style(), center: [-71.25, 44.3], zoom: 8, maxPitch: 75,
      attributionControl: { compact: true }, cooperativeGestures: Boolean(cooperative), ...mapOpts,
    });
  } catch (err) {
    console.error(err);
    el.innerHTML = '<p class="map-error">This browser couldn’t start the 3D map (WebGL is unavailable). The zone list and pages still work.</p>';
    return null;
  }
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-left');
  const legend = legendControl(legendContent);
  map.addControl(layerControl((on) => legend.setSlope(on)), 'top-left');
  map.addControl(legend, 'bottom-right');
  return map;
}

/** Toggles for slope shading and 3D terrain, with a legend when shading is on. */
function layerControl(onSlope) {
  let box;
  return {
    onAdd(map) {
      box = document.createElement('div');
      box.className = 'maplibregl-ctrl map-layers';
      box.innerHTML = `
        <button type="button" data-act="slope" aria-pressed="false">Slope angle</button>
        <button type="button" data-act="tilt" aria-pressed="false">3D terrain</button>
        <div class="map-legend" hidden>
          <strong class="map-legend__zoom" role="status"></strong>
          ${RATINGS.slice(1).map((r) => `<span><i style="background:${r.color}"></i>${r.min}°${r.max === 90 ? '+' : `–${r.max}°`}</span>`).join('')}
          <span><i style="background:#787878"></i>No data</span>
          <small><b>No shading outside dashed boxes</b>, which doesn’t mean gentle. 4 m lidar detail, summarised when zoomed out. Not an avalanche assessment.</small>
        </div>`;
      const legend = box.querySelector('.map-legend');
      const zoomNote = box.querySelector('.map-legend__zoom');
      // Tiles start at zoom 13, which MapLibre requests from about map zoom 11.5.
      const noteZoom = () => { zoomNote.textContent = map.getZoom() < 11.5 ? 'Zoom in on a dashed box to see shading.' : ''; };
      map.on('zoom', noteZoom);
      box.addEventListener('click', async (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        const on = btn.getAttribute('aria-pressed') !== 'true';
        if (btn.dataset.act === 'slope') {
          if (on) {
            try {
              // The button can be pressed before the map style is ready.
              if (!map.getSource('slope-areas')) await new Promise((ready) => map.once('style.load', ready));
              map.getSource('slope-areas').setData(areaFeatures((await slopeManifest()).areas));
            } catch (err) {
              console.error(err);
              legend.hidden = false;
              legend.textContent = 'Slope shading didn’t load. Don’t read the plain map as gentle ground.';
              return;
            }
          }
          for (const id of ['slope', 'slope-areas']) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
          legend.hidden = !on;
          onSlope(on);
          noteZoom();
        } else {
          map.setTerrain(on ? { source: 'terrain3d', exaggeration: 1.35 } : null);
          map.easeTo({ pitch: on ? 62 : 0, bearing: on ? map.getBearing() : 0 });
        }
        btn.setAttribute('aria-pressed', on);
      });
      return box;
    },
    onRemove() { box.remove(); },
  };
}

/** A collapsible key to the markers and lines on this map. It starts open only where there's room. */
function legendControl(content = {}) {
  let box;
  const lines = content.lines || [];
  const draw = (slope) => {
    box.querySelector('.map-key__body').innerHTML = legendHtml({ ...content, lines: slope ? [...lines, 'slopeArea'] : lines });
  };
  return {
    onAdd(map) {
      box = document.createElement('details');
      box.className = 'maplibregl-ctrl map-key';
      box.innerHTML = '<summary>Legend</summary><div class="map-key__body" tabindex="0" role="region" aria-label="Map legend"></div>';
      draw(false);
      const el = map.getContainer();
      box.open = el.clientWidth >= 700 && el.clientHeight >= 520;
      // Keep the open panel inside the map, clear of the controls above and below it.
      const fit = () => box.style.setProperty('--key-max', `${Math.max(110, el.clientHeight - 215)}px`);
      map.on('resize', fit);
      fit();
      return box;
    },
    onRemove() { box.remove(); },
    setSlope: draw,
  };
}

/** Which line symbols a zone's map needs. */
export const lineKeys = (zone) => [
  ...(zone.trails.some((t) => t.role === 'down') ? ['down'] : []),
  ...(zone.trails.some((t) => t.role === 'up') ? ['up'] : []),
  ...(zone.sketches?.length ? ['sketch'] : []),
  'path',
];

/** Draws a zone's lines, coloured by rating; skin tracks are dashed. */
export function addTrails(map, zone, { activeSlug = null, onPick } = {}) {
  addSketches(map, zone.sketches);
  if (!zone.trails.length) return;
  const features = zone.trails.map((t) => ({
    type: 'Feature',
    properties: { slug: t.slug, name: t.name, role: t.role, color: t.role === 'up' ? INK : ratingFor(t.maxPitch).color,
                  active: !activeSlug || activeSlug === t.slug },
    geometry: { type: 'LineString', coordinates: t.line },
  }));
  map.addSource('trails', { type: 'geojson', data: { type: 'FeatureCollection', features } });
  const opacity = ['case', ['get', 'active'], 1, 0.35];
  map.addLayer({ id: 'trail-case', type: 'line', source: 'trails', filter: ['==', ['get', 'role'], 'down'],
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': CASING, 'line-width': LINES.down.casing, 'line-opacity': opacity } });
  map.addLayer({ id: 'trail-down', type: 'line', source: 'trails', filter: ['==', ['get', 'role'], 'down'],
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': LINES.down.width, 'line-opacity': opacity } });
  map.addLayer({ id: 'trail-up-case', type: 'line', source: 'trails', filter: ['==', ['get', 'role'], 'up'],
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': CASING, 'line-width': LINES.up.casing, 'line-opacity': opacity } });
  map.addLayer({ id: 'trail-up', type: 'line', source: 'trails', filter: ['==', ['get', 'role'], 'up'],
    paint: { 'line-color': LINES.up.color, 'line-width': LINES.up.width, 'line-dasharray': LINES.up.dash, 'line-opacity': opacity } });
  map.addLayer({ id: 'trail-name', type: 'symbol', source: 'trails', minzoom: 13,
    layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': BOLD, 'text-size': 12 },
    paint: { 'text-color': INK, 'text-halo-color': '#FFF8E4', 'text-halo-width': 2 } });
  if (onPick) {
    for (const id of ['trail-down', 'trail-up']) {
      map.on('click', id, (e) => onPick(e.features[0].properties.slug));
      map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
    }
  }
}

/** Rough routes from a shared map: one dotted colour, never a rating colour. */
function addSketches(map, sketches = []) {
  if (!sketches.length) return;
  const features = sketches.map((s) => ({
    type: 'Feature', properties: { label: `${s.name} (sketch, unrated)` },
    geometry: { type: 'LineString', coordinates: s.line },
  }));
  map.addSource('sketches', { type: 'geojson', data: { type: 'FeatureCollection', features } });
  map.addLayer({ id: 'sketch-line', type: 'line', source: 'sketches',
    layout: { 'line-cap': LINES.sketch.cap, 'line-join': 'round' }, paint: { 'line-color': LINES.sketch.color, 'line-width': LINES.sketch.width, 'line-dasharray': LINES.sketch.dash } });
  map.addLayer({ id: 'sketch-name', type: 'symbol', source: 'sketches', minzoom: 11,
    layout: { 'symbol-placement': 'line', 'text-field': ['get', 'label'], 'text-font': BOLD, 'text-size': 12 },
    paint: { 'text-color': LINES.sketch.color, 'text-halo-color': '#FFF8E4', 'text-halo-width': 2 } });
}

export function bounds(coords) {
  const b = new maplibregl.LngLatBounds();
  coords.forEach((c) => b.extend(c));
  return b;
}

export function pinElement(zone, rating) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'pin';
  const pitch = rating ? `Steepest mapped line: ${ratingFor(rating).name}` : 'Not yet rated';
  el.setAttribute('aria-label', `${zone.name}. ${KINDS[zone.kind].label}. ${pitch}`);
  el.innerHTML = `<span class="pin__disc">${markerSvg(zone.kind, rating)}</span><span class="pin__name">${zone.name}</span>`;
  return el;
}

export function homeElement() {
  const el = document.createElement('div');
  el.className = 'pin-home';
  el.title = 'Your starting point';
  el.innerHTML = homeSvg();
  return el;
}
