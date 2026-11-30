import { RATINGS, ratingFor, rangeText, badge } from './ratings.js';
import { aspectRose, aspectNote, profileChart, wireProfile, SECTOR_NAMES } from './charts.js';
import { createMap, addTrails, bounds, pinElement, homeElement, lineKeys } from './map.js';
import { KINDS } from './symbols.js';
import * as svc from './services.js';
import { watchOuts, loadedAt } from './wxdata.js';
import { renderForecast } from './wxview.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ft = (n) => (n == null ? null : `${Math.round(n).toLocaleString()} ft`);
const ext = (url, label, cls = '') => `<a class="${cls}" href="${url}" target="_blank" rel="noopener">${label}<span class="sr"> (opens in a new tab)</span></a>`;
/** Who a zone's listed facts come from. */
const sourceName = (z) => ({ tour: 'the guidebook', cta: 'CTA' }[z.kind] || 'GBA');

const verticalMax = (z) => {
  const v = z.published.vertical;
  if (typeof v === 'number') return v;
  if (v) return Math.max(...v.replaceAll(',', '').match(/\d+/g).map(Number));
  return z.measured ? z.measured.top - z.measured.base : 0;
};

/** Best available base, top and vertical, each labelled with where it came from. */
function elevationFacts(z) {
  const p = z.published, m = z.measured;
  const pick = (pub, meas) => (pub != null ? { v: pub, src: z.kind === 'tour' ? 'From the guidebook' : `Published by ${sourceName(z)}` }
    : meas != null ? { v: meas, src: 'Measured on mapped lines' } : { v: null, src: 'Not published or mapped' });
  const vertical = pick(p.vertical, m ? m.top - m.base : null);
  return { base: pick(p.base, m?.base), top: pick(p.top, m?.top), vertical };
}
const verticalText = (z) => {
  const v = elevationFacts(z).vertical.v;
  return v == null ? 'Vertical unknown' : `${typeof v === 'number' ? v.toLocaleString() : v} ft vertical`;
};

const facesText = (z) => {
  if (z.measured) {
    const top = Object.entries(z.measured.aspect).sort((a, b) => b[1] - a[1]);
    return { short: top.slice(0, 2).map((x) => x[0]).join(' and '), main: top[0][0] };
  }
  const note = z.published.aspectNote;
  if (!note) return null;
  return { short: note, main: { North: 'N', Northeast: 'NE' }[note] };
};

const pitchSpan = (z) => {
  if (!z.measured) return badge(null);
  const lo = ratingFor(z.measured.minPitch), hi = ratingFor(z.measured.maxPitch);
  return lo.level === hi.level ? badge(z.measured.maxPitch)
    : `<span class="rating-span">${badge(z.measured.minPitch)}<span>to</span>${badge(z.measured.maxPitch)}</span>`;
};

function snowText(w) {
  if (w.snow48 == null) return 'Snow forecast unavailable';
  if (w.snow48 < 0.1) return 'No new snow forecast in 48 h';
  return `${w.snow48 < 1 ? 'Under 1' : Math.round(w.snow48)}″ snow forecast in 48 h`;
}

// ===========================================================================
// Home: map + "where should I ski today" list
// ===========================================================================
const prefs = { sort: 'name', ability: '', state: '', maxDrive: '', noAvy: false };

export function homeView(root, { zones }) {
  const snow = new Map();
  root.innerHTML = `
  <div class="home">
    <aside class="finder" aria-label="Find a zone">
      <div class="finder__head">
        <h1>Where are you skiing today?</h1>
        <p>${zones.length} glade zones, historic trails and guidebook tours in New England and New York.</p>
        <form class="from" novalidate>
          <label for="addr">Starting from</label>
          <div class="from__row">
            <input id="addr" name="addr" autocomplete="street-address" placeholder="Street address, town or ZIP">
            <button class="btn" type="submit">Get drive times</button>
          </div>
          <div class="from__opts">
            <label><input type="checkbox" name="remember"> Remember on this device</label>
            <button type="button" class="linklike" data-act="locate">Use my current location</button>
          </div>
          <p class="from__status" role="status"></p>
          <p class="fine">Your address goes to OpenStreetMap’s Nominatim to find it. Its coordinates then go to the OSRM routing service. Times ignore traffic and winter road conditions, and can differ a lot from your phone’s navigation.</p>
        </form>
      </div>
      <div class="controls">
        <label>Sort by
          <select name="sort">
            <option value="name">Name</option><option value="drive">Shortest drive</option>
            <option value="snow">Most forecast snow</option><option value="vertical">Most vertical</option>
            <option value="north">North to south</option>
          </select></label>
        <label>Terrain for
          <select name="ability">
            <option value="">Any ability</option><option value="beginner">Newer tourers</option>
            <option value="intermediate">Intermediate</option><option value="advanced">Advanced</option><option value="expert">Expert</option>
          </select></label>
        <label>Max drive
          <select name="maxDrive">
            <option value="">No limit</option><option value="90">1.5 hours</option><option value="150">2.5 hours</option><option value="210">3.5 hours</option>
          </select></label>
        <label>State
          <select name="state"><option value="">All states</option><option value="NH">New Hampshire</option><option value="ME">Maine</option><option value="VT">Vermont</option><option value="NY">New York</option><option value="MA">Massachusetts</option></select></label>
        <label class="controls__check"><input type="checkbox" name="noAvy"> Hide zones with a posted avalanche warning</label>
      </div>
      <p class="fine controls__note">A zone without a warning is not necessarily free of avalanche hazard.</p>
      <p class="count" role="status"></p>
      <ol class="cards"></ol>
    </aside>
    <div class="home__map"><div class="map" id="map"></div></div>
  </div>`;

  const $ = (s) => root.querySelector(s);
  const form = $('.from'), status = $('.from__status'), list = $('.cards');
  const map = createMap($('#map'), { center: [-71.3, 44.3], zoom: 8.1,
    legend: { kinds: zones.map((z) => z.kind), home: true } });
  const markers = new Map();
  if (map) {
    for (const z of zones) {
      const el = pinElement(z, z.measured?.maxPitch);
      el.addEventListener('click', () => { location.hash = `#/zone/${z.slug}`; });
      markers.set(z.slug, new maplibregl.Marker({ element: el, anchor: 'top' }).setLngLat([z.pin[1], z.pin[0]]).addTo(map));
    }
    // Frame the core cluster; unconfirmed listings far to the north would zoom everything out.
    map.fitBounds(bounds(zones.filter((z) => z.kind !== 'pin').map((z) => [z.pin[1], z.pin[0]])), { padding: 70, duration: 0 });
    const zoomClass = () => $('#map').classList.toggle('map--far', map.getZoom() < 9.3);
    map.on('zoom', zoomClass);
    zoomClass();
  }

  let homeMarker;
  function drawHome() {
    homeMarker?.remove();
    const h = svc.getHome();
    if (!h || !map) return;
    homeMarker = new maplibregl.Marker({ element: homeElement() }).setLngLat([h.lon, h.lat]).addTo(map);
  }

  function visible() {
    const h = svc.getHome();
    const drive = (z) => h?.times[z.slug]?.minutes ?? Infinity;
    const out = zones.filter((z) =>
      (!prefs.state || z.state === prefs.state)
      && (!prefs.ability || z.published.ability.includes(prefs.ability))
      && (!prefs.noAvy || !z.alerts.some((a) => a.level === 'avalanche'))
      && (!prefs.maxDrive || !h || drive(z) <= +prefs.maxDrive));
    const by = {
      name: (a, b) => a.name.localeCompare(b.name),
      drive: (a, b) => drive(a) - drive(b),
      snow: (a, b) => (snow.get(b.slug) ?? -1) - (snow.get(a.slug) ?? -1),
      vertical: (a, b) => verticalMax(b) - verticalMax(a),
      north: (a, b) => b.pin[0] - a.pin[0],
    }[prefs.sort];
    // Unconfirmed listings always go last.
    const unsure = (z) => (z.kind === 'pin' ? 1 : 0);
    return out.sort((a, b) => unsure(a) - unsure(b) || by(a, b) || a.name.localeCompare(b.name));
  }

  function card(z) {
    const t = svc.getHome()?.times[z.slug];
    const faces = facesText(z);
    return `<li class="card" data-slug="${z.slug}">
      <a href="#/zone/${z.slug}">
        <div class="card__top">
          <div><h2>${esc(z.name)}</h2><p class="card__where">${z.subregion === 'Brandon Gap' ? 'Brandon Gap, ' : ''}${esc(z.town)}, ${z.state}${z.kind === 'glade' ? '' : `. ${KINDS[z.kind].label}`}</p></div>
          ${t ? `<p class="card__drive"><b>${svc.driveText(t.minutes)}</b><span>${t.miles} mi</span></p>` : ''}
        </div>
        <p class="card__facts"><span>${verticalText(z)}</span>${faces ? `<span>Faces ${faces.short}</span>` : ''}</p>
        <div class="card__rating">${z.measured ? '<span class="card__label">Mapped lines</span>' : ''}${pitchSpan(z)}${z.ratingCaveat ? '<span class="card__partial">Doesn’t cover all terrain</span>' : ''}</div>
        <p class="card__wx" data-wx></p>
        ${z.closed ? '<p class="card__avy">Reported closed. Check before you go</p>' : ''}
        ${z.alerts.some((a) => a.level === 'avalanche') ? '<p class="card__avy">Avalanche hazard warning</p>' : ''}
      </a></li>`;
  }

  const weather = new Map();
  const stamps = new Map();
  function paintWeather(slug) {
    const slot = list.querySelector(`[data-slug="${slug}"] [data-wx]`);
    const w = weather.get(slug);
    if (!slot || w === undefined) { if (slot) slot.textContent = 'Loading forecast'; return; }
    if (!w) { slot.textContent = 'Forecast unavailable. Open the zone for forecast links.'; return; }
    const p = w.periods[0];
    const flags = watchOuts(w).map((f) => `<span class="wx-tag wx-tag--${f.kind}">${f.short}</span>`).join('');
    slot.innerHTML = `<b>${esc(p.name)}: ${p.temp}°${p.unit}</b> ${esc(p.short)}. <span class="${w.snow48 >= 1 ? 'is-snow' : ''}">${snowText(w)}.</span>${w.refreshFailed ? ` Couldn’t refresh; loaded ${loadedAt(w)}.` : ''}${flags ? `<span class="wx-tags" aria-label="Next 48 hours">${flags}</span>` : ''}`;
  }

  function render() {
    const h = svc.getHome();
    const rows = visible();
    list.innerHTML = rows.length ? rows.map(card).join('')
      : '<li class="empty">No zones match. Widen the drive time or clear a filter.</li>';
    rows.forEach((z) => paintWeather(z.slug));
    const notes = [`Showing ${rows.length} of ${zones.length}`];
    if (!h && (prefs.sort === 'drive' || prefs.maxDrive)) notes.push('Add a starting point to use drive time.');
    const unrated = zones.filter((z) => !z.published.ability.length).length;
    if (prefs.ability && unrated) notes.push(`${unrated} with no ability information are hidden.`);
    $('.count').textContent = notes.join('. ');
    const keep = new Set(rows.map((z) => z.slug));
    markers.forEach((m, slug) => { m.getElement().hidden = !keep.has(slug); });
    status.innerHTML = h ? `Drive times from <b>${esc(h.label)}</b>. <button type="button" class="linklike" data-act="clear">Clear</button>` : '';
    drawHome();
  }

  async function useHome(getPlace) {
    const btn = form.querySelector('.btn');
    btn.disabled = true;
    try {
      status.textContent = 'Finding your starting point';
      const place = await getPlace();
      status.textContent = 'Calculating drive times';
      prefs.sort = 'drive';
      $('[name=sort]').value = 'drive';
      await svc.setHome(place, zones, form.remember.checked);
    } catch (err) {
      console.error(err);
      status.textContent = err.message === 'not-found' ? 'We couldn’t find that address. Try adding the town and state, or just a ZIP code.'
        : err.code === 1 ? 'Location access is blocked. Type an address instead.'
        : 'Drive times aren’t available right now. Try again in a minute.';
    } finally { btn.disabled = false; }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = form.addr.value.trim();
    if (!q) { status.textContent = 'Type an address, town or ZIP code first.'; return; }
    useHome(() => svc.geocode(q));
  });
  root.querySelector('.finder').addEventListener('click', (e) => {
    const act = e.target.dataset?.act;
    if (act === 'locate') useHome(svc.locate);
    if (act === 'clear') { svc.clearHome(); form.addr.value = ''; }
  });
  $('.controls').addEventListener('change', (e) => {
    prefs[e.target.name] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    render();
  });
  for (const [k, v] of Object.entries(prefs)) {
    const el = $(`.controls [name=${k}]`);
    if (el.type === 'checkbox') el.checked = v; else el.value = v;
  }
  const hover = (e, on) => {
    const li = e.target.closest('.card');
    if (li) markers.get(li.dataset.slug)?.getElement().classList.toggle('is-hot', on);
  };
  list.addEventListener('pointerover', (e) => hover(e, true));
  list.addEventListener('pointerout', (e) => hover(e, false));
  list.addEventListener('focusin', (e) => hover(e, true));
  list.addEventListener('focusout', (e) => hover(e, false));

  const off = svc.onHome(render);
  let alive = true, resort;
  render();
  function showWeather(slug, w) {
    if (!alive) return;
    const stamp = w ? svc.forecastStamp(w) : 'failed';
    if (stamps.get(slug) === stamp) return;
    stamps.set(slug, stamp);
    const before = snow.get(slug);
    weather.set(slug, w);
    snow.set(slug, w?.snow48);
    paintWeather(slug);
    // Rebuilding the list moves things around, so only do it when the order could change.
    if (prefs.sort === 'snow' && before !== w?.snow48) { clearTimeout(resort); resort = setTimeout(render, 600); }
  }
  const loadWeather = () => zones.forEach((z) => svc.forecast(z)
    .then((w) => showWeather(z.slug, w), () => showWeather(z.slug, null)));
  loadWeather();
  const stopRefresh = svc.keepFresh(loadWeather);

  return () => { alive = false; clearTimeout(resort); stopRefresh(); off(); map?.remove(); };
}

// ===========================================================================
// Zone detail
// ===========================================================================
const ALERT_TITLE = { avalanche: 'Avalanche hazard', access: 'Access', etiquette: 'Before you go' };

const fact = (label, value, note = '') =>
  `<div class="fact"><dt>${label}</dt><dd>${value ?? '<span class="unknown">Unknown</span>'}${note ? `<small>${note}</small>` : ''}</dd></div>`;

function forecastLinks(z) {
  const elev = elevationFacts(z);
  const top = elev.top.v;
  const items = [`<li>${ext(svc.pointForecastUrl(z), 'weather.gov point forecast')}<span>For this zone’s map pin${z.pinElevation ? `, at about ${ft(z.pinElevation)}` : ''}. Upper slopes will run colder and windier.</span></li>`];
  if (z.state === 'NH' && z.whiteMountains) {
    items.push(`<li>${ext(svc.LINKS.summitsNH, 'Higher Summits Forecast, Mount Washington Observatory')}<span>For the high White Mountain summits.${top && top < 3500 ? ` This zone tops out near ${ft(top)}, well below them, so use it for the wider storm and wind picture.` : ''}</span></li>`);
  }
  if (z.state === 'VT') {
    items.push(`<li>${ext(svc.LINKS.summitsVT, 'Vermont Higher Summits Forecast, NWS Burlington')}<span>Valid for 3,000 to 5,000 ft peaks.</span></li>`);
  }
  return `<ul class="linklist">${items.join('')}</ul>`;
}

function avalancheBlock(z) {
  const steep = z.measured && z.measured.share30 > 0
    ? `<p>About ${z.measured.share30}% of the sampled ground along mapped descent lines is 30° or steeper, which is steep enough to slide. This doesn’t count slopes above or beside the lines.</p>` : '';
  let mwac = '';
  if (z.whiteMountains) {
    const lead = z.mwac === 'area'
      ? 'This trail is in the Presidential Range. Read the forecast before you go.'
      : 'Check MWAC’s forecast-area map. If this zone is outside it, the forecast is regional context only and does not assess these slopes.';
    mwac = `<p>${lead}</p><p class="btn-row">${ext(svc.LINKS.mwacForecast, 'MWAC avalanche forecast', 'btn')} ${ext(svc.LINKS.mwacArea, 'Forecast-area map', 'btn btn--ghost')}</p>`;
  } else {
    mwac = '<p>We aren’t aware of an avalanche forecast for this zone. Assess the terrain and snowpack yourself.</p>';
  }
  return `<section class="panel"><h2>Avalanche information</h2>${mwac}${steep}</section>`;
}

const caveat = (z) => (z.ratingCaveat
  ? `<p class="caveat"><strong>This rating doesn’t cover all the terrain.</strong> ${esc(z.ratingCaveat)}</p>` : '');

/** Where a guidebook tour sits in the book, and what we found when we checked on it. */
function tourNotes(z) {
  if (z.kind !== 'tour') return '';
  const checked = new Date(`${z.checked}T12:00:00`).toLocaleDateString('en-US', { dateStyle: 'long' });
  return `<section><h2>Update notes</h2>
    <p class="fine">Checked ${checked}. These notes aren’t live and may not cover every change. Confirm access, parking and conditions before you go.</p>
    <ul class="prose">${z.updates.map((u) => `<li>${esc(u)}</li>`).join('')}</ul>
    <p class="fine">In the guidebook: tour ${z.book.n}, page ${z.book.page}. The book rates it “${esc(z.book.difficulty)}”. That isn’t our pitch rating.</p></section>`;
}

/** One entry in a Sources list: a link (or plain title) and what it supplied. */
const source = (url, label, note = '') => `<li>${url ? ext(url, label) : `<b>${label}</b>`}${note ? `<span>${note}</span>` : ''}</li>`;
const usgsSource = (note) => source('https://www.usgs.gov/3d-elevation-program', 'USGS 3D Elevation Program', note);

/** The distinct sources behind a set of route sketches. */
const sketchSources = (sketches) => [...new Map(sketches.map((s) => [s.source.url, s.source])).values()];
const sketchLinks = (sketches) => sketchSources(sketches).map((s) => ext(s.url, esc(s.label))).join(' and ');

/** Every zone page, and every trail page when `trail` is given, ends with this. */
function sourcesSection(z, trail) {
  const items = [];
  if (z.gbaUrl) {
    const [label, note] = z.kind === 'pin' ? ['GBA glade map', 'Where this listing comes from.']
      : z.kind === 'ccc' ? ['GBA CCC trails page', 'Trail facts, summarised. Check it for current notices.']
      : ['GBA zone page', 'Zone facts, summarised. Check it for current notices.'];
    items.push(source(z.gbaUrl, label, note));
  }
  if (z.avenzaUrl) items.push(source(z.avenzaUrl, 'GBA map on Avenza', 'GBA’s own map. Download it before you lose signal.'));
  if (z.book) {
    items.push(source(null, `David Goodman, <i>Best Backcountry Skiing in the Northeast</i>, tour ${z.book.n}, page ${z.book.page}`,
      z.kind === 'tour' ? 'Tour facts, summarised in our own words. A printed book, so there’s no link.'
        : 'Compare its details with GBA’s. A printed book, so there’s no link.'));
  }
  (z.extraLinks || []).forEach((l) => items.push(source(l.url, esc(l.label), esc(l.note || ''))));
  if (trail) {
    if (trail.source) items.push(source(trail.source.url, esc(trail.source.label), 'Line geometry, from a downloadable trail file.'));
    trail.osmIds.forEach((id) => items.push(source(`https://www.openstreetmap.org/way/${id}`, `OpenStreetMap way ${id}`, 'Line geometry, © OpenStreetMap contributors (ODbL).')));
    items.push(usgsSource('Elevation data behind this line’s measurements. Not field-checked.'));
  } else {
    sketchSources(z.trails.filter((t) => t.source)).forEach((s) => items.push(source(s.url, esc(s.label), 'Geometry for mapped lines.')));
    if (z.trails.some((t) => t.osmIds.length)) {
      const ways = z.trails.flatMap((t) => t.osmIds.map((id) => ext(`https://www.openstreetmap.org/way/${id}`, `way ${id}`)));
      items.push(source('https://www.openstreetmap.org/copyright', '© OpenStreetMap contributors', `Mapped lines (ODbL): ${ways.join(', ')}.`));
    }
    sketchSources(z.sketches).forEach((s) => items.push(source(s.url, esc(s.label), 'Rough route sketches, from an exported file. Never measured or rated.')));
    items.push(usgsSource(z.trails.length ? 'Pin elevation and line measurements.' : 'Pin elevation.'));
    items.push(source(svc.pointForecastUrl(z), 'National Weather Service', 'Live forecast for this map pin.'));
  }
  return `<section class="wide sources"><h2>Sources</h2><ul class="linklist">${items.join('')}</ul>
    <p class="fine"><a href="#/about">How this site uses its sources</a></p></section>`;
}

/** Who drew a zone's measured lines. */
function lineOrigin(z) {
  return [z.trails.some((t) => t.osmIds.length) && 'OpenStreetMap volunteers', z.trails.some((t) => t.source) && 'Trail Finder trail files']
    .filter(Boolean).join(' and ');
}

function trailTable(z) {
  const down = z.trails.filter((t) => t.role === 'down');
  const up = z.trails.filter((t) => t.role === 'up');
  const known = z.knownTrails.length
    ? `<p class="fine">${z.kind === 'cta' ? 'The zone map linked under Sources also names these' : 'GBA also names these'}, which we haven’t mapped: ${z.knownTrails.map(esc).join(', ')}.</p>` : '';
  const sketched = z.sketches.length
    ? `<p class="caveat"><strong>The dotted purple ${z.sketches.length === 1 ? 'line is a rough sketch' : 'lines are rough sketches'}</strong> from ${sketchLinks(z.sketches)}. A sketch may mix the way up and the way down, or outline an area. Long straight stretches may not follow the ground. It isn’t field-checked, measured or rated, and it doesn’t show that you may ski there. Don’t navigate by it.</p>` : '';
  if (!down.length) {
    return `<section class="wide"><h2>Trails</h2><div class="gap">
      <p><b>We don’t have mapped lines for this zone yet,</b> so there are no trail pages, pitch ratings or measured aspect.${z.gbaUrl ? ' Use GBA’s own map for the layout.' : ''}</p>
      ${z.mapUrl ? `<p class="btn-row">${ext(z.mapUrl, 'See the zone map', 'btn')}</p>` : ''}
      ${z.gbaUrl ? `<p class="btn-row">${z.avenzaUrl ? ext(z.avenzaUrl, 'Get the GBA map on Avenza', 'btn') : ''} ${ext(z.gbaUrl, 'GBA zone page', 'btn btn--ghost')}</p>` : ''}</div>${sketched}${known}</section>`;
  }
  const rows = down.map((t) => `<tr>
      <th scope="row"><a href="#/zone/${z.slug}/${t.slug}">${esc(t.name)}</a>${t.unnamed ? '<small>Placeholder name</small>' : ''}</th>
      <td>${badge(t.maxPitch)}</td><td>${Math.floor(t.maxPitch)}°</td><td>${Math.round(t.avgPitch)}°</td>
      <td>${ft(t.vertical)}</td><td>${t.miles.toFixed(2)} mi</td><td>${t.faces ?? '–'}</td></tr>`).join('');
  return `<section class="wide"><h2>Trails</h2>
    <div class="table-scroll"><table class="trails">
      <thead><tr><th>Descent line</th><th><a href="#/scale">Rating</a></th><th>Steepest 200 ft</th><th>Average</th><th>Vertical</th><th>Length</th><th>Faces</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    ${up.length ? `<h3>Skin tracks</h3><ul class="uptracks">${up.map((t) => `<li><a href="#/zone/${z.slug}/${t.slug}">${esc(t.name)}</a><span>${ft(t.vertical)} gain, ${t.miles.toFixed(2)} mi</span></li>`).join('')}</ul>` : ''}
    <p class="fine">Lines come from ${lineOrigin(z)}, and measurements from USGS elevation data. ${z.kind === 'cta' ? 'CTA' : 'GBA'} hasn’t reviewed them, and a mapped line may cover only part of a run.</p>${sketched}${known}</section>`;
}

function wireForecast(slot, z) {
  let alive = true, shown;
  const load = () => svc.forecast(z).then((w) => {
    const stamp = svc.forecastStamp(w);
    if (!alive || stamp === shown) return;
    renderForecast(slot, w);
    shown = stamp;
  }).catch((err) => {
    if (!alive || shown === 'failed') return;
    console.error(err);
    shown = 'failed';
    slot.innerHTML = '<p>The live forecast didn’t load. Use the forecast links below.</p>';
  });
  load();
  const stopRefresh = svc.keepFresh(load);
  return () => { alive = false; stopRefresh(); };
}

function directionsTarget(z) {
  if (z.kind === 'cta') return 'the parking point on CTA’s map';
  if (z.kind === 'ccc' && z.drive) return 'GBA’s map pin for the Pinkham Notch trailhead';
  if (z.drive) return 'this entry’s trailhead point';
  return `${z.kind === 'tour' ? 'this site’s' : 'GBA’s'} map pin`;
}

/** Who to report to and support, which depends on who looks after the zone. */
function supportLinks(z) {
  const item = (url, label, note) => `<li>${ext(url, label)}<span>${note}</span></li>`;
  if (z.kind === 'cta') return item(svc.LINKS.ctaJoin, 'Join or support CTA', 'CTA and its local chapters look after these zones.');
  return item(svc.LINKS.gbaObs, 'Community ski observations', 'Reports from other skiers, via GBA.')
    + item(svc.LINKS.gbaDonate, 'Join or support GBA', 'Volunteers cut and care for this terrain.');
}

export function zoneView(root, { zones, zone: z }) {
  const elev = elevationFacts(z);
  const faces = facesText(z);
  const sun = svc.daylight(z.pin);
  const value = (e) => (e.v == null ? null : typeof e.v === 'number' ? ft(e.v) : `${e.v} ft`);
  const near = zones.filter((o) => o !== z)
    .map((o) => [o, Math.hypot((o.pin[0] - z.pin[0]) * 69, (o.pin[1] - z.pin[1]) * 50)])
    .sort((a, b) => a[1] - b[1]).slice(0, 3);

  root.innerHTML = `
  <article class="page">
    <header class="mast">
      <div class="mast__text">
        <a class="back" href="#/">All zones</a>
        <h1>${esc(z.name)}</h1>
        <p class="mast__where">${esc(z.town)}, ${z.state}. ${esc(z.subregion)}. ${KINDS[z.kind].label}.</p>
        <p class="mast__tag">${esc(z.tagline)}</p>
      </div>
      <div class="mast__map"><div class="map" id="map"></div></div>
    </header>
    ${z.alerts.map((a) => `<div class="alert alert--${a.level}"><strong>${ALERT_TITLE[a.level]}</strong><p>${esc(a.text)}</p></div>`).join('')}
    <dl class="facts">
      ${fact('Base', value(elev.base), elev.base.src)}
      ${fact('Top', value(elev.top), elev.top.src)}
      ${fact('Skiable vertical', value(elev.vertical), elev.vertical.src)}
      ${fact('Faces', faces?.short, z.measured ? 'Measured on mapped lines' : faces ? `Described by ${sourceName(z)}` : '')}
      ${fact('Outing', z.published.tour, z.published.miles ? `${z.published.miles} mi trail` : '')}
      ${fact('Drive', '<span data-drive></span>')}
    </dl>
    <div class="columns">
      <div class="col-main">
        ${tourNotes(z)}
        <section><h2>The lay of the land</h2><p class="prose">${esc(z.description)}</p></section>
        <section><h2>Weather</h2><div class="wx" data-forecast><p>Loading the forecast</p></div>${forecastLinks(z)}</section>
      </div>
      <div class="col-side">
        <section class="panel"><h2>Pitch and aspect</h2>
          <div class="panel__rating">${pitchSpan(z)}</div>
          ${caveat(z)}
          ${z.measured ? `<p class="fine">Range across ${z.measured.lines} mapped descent ${z.measured.lines === 1 ? 'line' : 'lines'}. <a href="#/scale">How we rate pitch</a></p>
          ${aspectRose(z.measured.aspect)}<p>${aspectNote(faces.main)}</p>`
          : faces?.main ? `<p>${z.kind === 'tour' ? 'The guidebook' : 'GBA'} describes this zone as ${faces.short.toLowerCase()}-facing. ${aspectNote(faces.main)}</p>` : '<p>No mapped lines yet, so pitch and aspect aren’t measured.</p>'}
        </section>
        ${avalancheBlock(z)}
        <section class="panel"><h2>Getting there</h2>
          <p>${esc(z.parking)}</p>
          <p class="fine">${esc(z.access)}</p>
          <p class="btn-row">${ext(svc.directionsUrl(z), 'Directions', 'btn')} ${ext(svc.LINKS.roads, 'Road conditions', 'btn btn--ghost')}</p>
          <p class="fine">Directions and drive times go to ${directionsTarget(z)}. Confirm parking against the description above.</p>
        </section>
        <section class="panel"><h2>Daylight today</h2>
          <p class="sun"><span><b>${sun.rise}</b> sunrise</span><span><b>${sun.set}</b> sunset</span></p>
          <p class="fine">${sun.hours} of daylight. Mountain shadows and tree cover darken things earlier.</p></section>
        <section class="panel"><h2>Reports and support</h2><ul class="linklist">
          ${supportLinks(z)}
        </ul></section>
        <section class="panel"><h2>In an emergency</h2><p>Call 911 and say you need backcountry rescue. Don’t count on cell service. Tell someone your plan and return time before you leave.</p></section>
      </div>
    </div>
    ${trailTable(z)}
    ${sourcesSection(z)}
    <section class="wide"><h2>Nearby</h2><ul class="nearby">${near.map(([o, mi]) => `<li><a href="#/zone/${o.slug}"><b>${esc(o.name)}</b><span>About ${Math.round(mi)} mi away in a straight line. ${verticalText(o)}.</span></a></li>`).join('')}</ul></section>
  </article>`;

  const driveSlot = root.querySelector('[data-drive]');
  const paintDrive = (h) => {
    const t = h?.times[z.slug];
    driveSlot.innerHTML = t ? `${svc.driveText(t.minutes)}<small>${t.miles} mi from ${esc(h.label)}</small>`
      : '<a class="drive-cta" href="#/">Add your address</a>';
  };
  paintDrive(svc.getHome());
  const off = svc.onHome(paintDrive);
  const stopWx = wireForecast(root.querySelector('[data-forecast]'), z);

  const map = createMap(root.querySelector('#map'), { center: [z.pin[1], z.pin[0]], zoom: 13.4, cooperative: true,
    legend: { kinds: [z.kind], lines: lineKeys(z) } });
  if (map) {
    new maplibregl.Marker({ element: pinElement(z, z.measured?.maxPitch), anchor: 'top' }).setLngLat([z.pin[1], z.pin[0]]).addTo(map);
    map.once('style.load', () => {
      addTrails(map, z, { onPick: (slug) => { location.hash = `#/zone/${z.slug}/${slug}`; } });
      const lines = [...z.trails, ...z.sketches].flatMap((t) => t.line);
      if (lines.length) {
        map.fitBounds(bounds([...lines, [z.pin[1], z.pin[0]]]), { padding: 60, duration: 0 });
      }
    });
  }
  return () => { off(); stopWx(); map?.remove(); };
}

// ===========================================================================
// Trail detail
// ===========================================================================
export function trailView(root, { zone: z, trail: t }) {
  const up = t.role === 'up';
  const i = z.trails.indexOf(t);
  const prev = z.trails[i - 1], next = z.trails[i + 1];
  root.innerHTML = `
  <article class="page">
    <header class="trailhead">
      <a class="back" href="#/zone/${z.slug}">${esc(z.name)}</a>
      <h1>${esc(t.name)}</h1>
      <p>${up ? 'Skin track (uphill route)' : 'Descent line'} in ${esc(z.name)}, ${esc(z.town)}, ${z.state}</p>
      ${up ? '' : `<div class="trailhead__rating">${badge(t.maxPitch)}<span>${ratingFor(t.maxPitch).feel}</span></div>`}
      ${t.unnamed ? '<p class="fine">The source data has no separate name for this line, so we gave it a placeholder.</p>' : ''}
    </header>
    ${caveat(z)}
    ${z.alerts.filter((a) => a.level === 'avalanche').map((a) => `<div class="alert alert--avalanche"><strong>Avalanche hazard</strong><p>${esc(a.text)}</p></div>`).join('')}
    <dl class="facts">
      ${fact('Top', ft(t.top))}${fact('Bottom', ft(t.base))}${fact(up ? 'Elevation gain' : 'Vertical', ft(t.vertical))}
      ${fact('Length', `${t.miles.toFixed(2)} mi`)}
      ${fact(up ? 'Steepest 200 ft' : 'Steepest 200 ft (sets rating)', `${Math.floor(t.maxPitch)}°`)}
      ${fact('Average pitch', `${Math.round(t.avgPitch)}°`)}
    </dl>
    <div class="columns">
      <div class="col-main">
        <section><h2>Profile</h2>${profileChart(t)}</section>
        <section><h2>On the map</h2><div class="trail-map"><div class="map" id="map"></div></div></section>
      </div>
      <div class="col-side">
        <section class="panel"><h2>Aspect</h2>${aspectRose(t.aspect)}
          ${t.faces ? `<p>Overall it faces ${SECTOR_NAMES[t.faces]}. ${aspectNote(t.faces)}</p>` : ''}</section>
        <section class="panel"><h2>Ground angle</h2>
          <p>90% of the ground under this line is ${Math.round(t.terrainP90)}° or gentler. ${t.share30}% is 30° or steeper.</p>
          <p class="fine">A line that cuts across a slope can have a gentle pitch while crossing much steeper ground. Turn on slope angle on the map to see around it. The map measures over a shorter distance, so it shows steeper patches than these figures.</p></section>
        ${t.mapperDifficulty ? `<section class="panel"><h2>Mapper’s difficulty tag</h2><p>The OpenStreetMap contributor marked this line “${esc(t.mapperDifficulty)}”. That tag is separate from our pitch rating and can reflect trees and features.</p></section>` : ''}
        <section class="panel"><h2>About this line</h2><p class="fine">Pitch says nothing about tree spacing, obstacles or snow.</p></section>
      </div>
    </div>
    ${sourcesSection(z, t)}
    <nav class="pager" aria-label="Other lines in this zone">
      ${prev ? `<a href="#/zone/${z.slug}/${prev.slug}"><span>Previous line</span>${esc(prev.name)}</a>` : '<span></span>'}
      ${next ? `<a href="#/zone/${z.slug}/${next.slug}"><span>Next line</span>${esc(next.name)}</a>` : '<span></span>'}
    </nav>
  </article>`;

  const map = createMap(root.querySelector('#map'), { cooperative: true, legend: { lines: lineKeys(z), cursor: true } });
  let cursor;
  if (map) {
    map.fitBounds(bounds(t.line), { padding: 50, duration: 0 });
    map.once('style.load', () => addTrails(map, z, { activeSlug: t.slug, onPick: (slug) => { location.hash = `#/zone/${z.slug}/${slug}`; } }));
    const el = document.createElement('div');
    el.className = 'pin-cursor';
    el.hidden = true;
    cursor = new maplibregl.Marker({ element: el }).setLngLat(t.line[0]).addTo(map);
  }
  wireProfile(root, t, (coord) => {
    if (!cursor || !coord) return;
    cursor.getElement().hidden = false;
    cursor.setLngLat(coord);
  });
  return () => map?.remove();
}

// ===========================================================================
// Reference pages
// ===========================================================================
export function scaleView(root, { zones }) {
  const all = zones.flatMap((z) => z.trails.filter((t) => t.role === 'down').map((t) => ({ z, t })));
  root.innerHTML = `
  <article class="page page--text">
    <header class="trailhead"><h1>The pitch scale</h1>
      <p>Resort colours only compare trails within one mountain. This scale uses angle, so a rating means the same thing in every zone here.</p></header>
    <ol class="scale">${RATINGS.map((r) => `<li style="--c:${r.color}">
      <div class="scale__angle"><b>${rangeText(r)}</b></div>
      <div>${badge((r.min + Math.min(r.max, 40)) / 2)}<p>${r.feel}</p><p class="fine">${r.resort}.</p>
      <p class="scale__examples">${all.filter(({ t }) => ratingFor(t.maxPitch) === r).slice(0, 4).map(({ z, t }) => `<a href="#/zone/${z.slug}/${t.slug}">${esc(t.name)}</a>`).join('') || '<span class="fine">No mapped lines in this class yet.</span>'}</p></div></li>`).join('')}</ol>
    <h2>How a line gets its rating</h2>
    <ul class="prose">
      <li>We sample elevation about every 10 m (33 ft) along the line.</li>
      <li>The rating comes from the steepest 60 m (about 200 ft) stretch. A short steep section counts, and a single rough sample doesn’t.</li>
      <li>We also report average pitch from top to bottom, and the angle of the ground under the line.</li>
    </ul>
    <h2>Why the map can look steeper than a rating</h2>
    <p class="prose">The map’s slope shading measures the ground over 4 m, so it picks up ledges, banks and gullies. Line ratings use a 60 m stretch, and the ground-angle figures on trail pages use about 24 m. Short steep patches on the map can sit on or beside a line with a gentler rating.</p>
    <h2>What the rating leaves out</h2>
    <p class="prose">Tree spacing, ledges, water bars, width, snow cover and consequences all change how hard a run feels. The rating is also not an avalanche rating. Slabs most often release on slopes of about 30° to 45°, but they can start above you or run onto gentle ground below.</p>
  </article>`;
  return () => {};
}

export function aboutView(root, { zones, built }) {
  const rows = zones.map((z) => {
    const down = z.trails.filter((t) => t.role === 'down').length;
    const missing = [!down && 'trail lines', z.published.base == null && 'published base', z.published.top == null && 'published top'].filter(Boolean);
    return `<tr><th scope="row"><a href="#/zone/${z.slug}">${esc(z.name)}</a></th><td>${down}</td><td>${z.trails.length - down}</td><td>${missing.join(', ') || 'None of the tracked items'}</td></tr>`;
  }).join('');
  root.innerHTML = `
  <article class="page page--text">
    <header class="trailhead"><h1>Where this information comes from</h1>
      <p>This is an independent proof of concept. It isn’t affiliated with or endorsed by Granite Backcountry Alliance, the Catamount Trail Association, the National Weather Service, Mount Washington Observatory or the Mount Washington Avalanche Center.</p></header>
    <ul class="prose">
      <li><b>GBA zone and CCC trail facts:</b> summarised from ${ext('https://granitebackcountryalliance.org', 'Granite Backcountry Alliance')} pages and its public glade map. Ability filters are our reading of GBA’s descriptions.</li>
      <li><b>CTA chapter zone facts:</b> summarised from ${ext('https://catamounttrail.org/bc-zones/', 'Catamount Trail Association')} pages, its public zone map and the zone maps it links. Ability filters are our reading of its descriptions, and some zones have none.</li>
      <li><b>Guidebook tour facts:</b> based on David Goodman’s <i>Best Backcountry Skiing in the Northeast</i>, summarised in our own words. Ability filters are our reading of its difficulty ratings. The book’s details may be out of date.</li>
      <li><b>Trail lines:</b> © ${ext('https://www.openstreetmap.org/copyright', 'OpenStreetMap contributors')} (ODbL). Some Vermont lines come from ${ext('https://www.trailfinder.info', 'Trail Finder')} trail files.</li>
      <li><b>Route sketches:</b> ${sketchLinks(zones.flatMap((z) => z.sketches))}, from exported files. Drawn only, never measured or rated.</li>
      <li><b>Measurements:</b> ${ext('https://www.usgs.gov/3d-elevation-program', 'USGS 3D Elevation Program')}.</li>
      <li><b>Slope shading:</b> ${ext('https://granit24a.sr.unh.edu/image/rest/services/ImageServices/LiDAR_Bare_Earth_DEM_NH_2022/ImageServer', 'NH GRANIT 2022 bare-earth lidar')} in New Hampshire, USGS 3DEP in Maine, Vermont and in any gaps. Slope is measured over 4 m on a 2 m grid, only inside boxes around each zone.</li>
      <li><b>Forecasts:</b> live from the National Weather Service API.</li>
      <li><b>Map:</b> ${ext('https://openfreemap.org', 'OpenFreeMap')} vector tiles and Terrain Tiles elevation, styled for this site.</li>
      <li><b>Drive times:</b> OSRM public server, with addresses found by OpenStreetMap Nominatim. Both are demo-grade services with usage limits.</li>
    </ul>
    <h2>Coverage and gaps</h2>
    <div class="table-scroll"><table class="trails"><thead><tr><th>Zone</th><th>Descent lines</th><th>Skin tracks</th><th>Still missing</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="fine">Data built ${esc(built)}. Zone facts can change between builds. Check the organisation that looks after a zone, and the land manager, before you go.</p>
  </article>`;
  return () => {};
}
