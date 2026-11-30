// Everything that talks to an outside service lives here.
import { digest, amount } from './wxdata.js';

const store = {
  get(area, k) { try { return JSON.parse(window[area].getItem(k)); } catch { return null; } },
  set(area, k, v) { try { window[area].setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } },
  del(area, k) { try { window[area].removeItem(k); } catch { /* storage blocked */ } },
};

async function getJSON(url, ms = 15000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`${res.status} from ${new URL(url).host}`);
    return await res.json();
  } finally { clearTimeout(timer); }
}

// ---- Weather: National Weather Service API -------------------------------
const WX_TTL = 30 * 60 * 1000;      // a full forecast is fetched again after this
const WX_RETRY = 2 * 60 * 1000;     // wait this long after a failed or partial fetch
const WX_KEEP = 6 * 60 * 60 * 1000; // never fall back to a forecast older than this
const wxPending = new Map();
const wxMemory = new Map(); // still works when storage is full or blocked
const wxFailedAt = new Map();

/**
 * The zone's forecast, fetched again once it's stale. If that fails, resolves to
 * the last full forecast marked `refreshFailed`, or rejects if there's none recent enough.
 */
export function forecast(zone) {
  const key = `wx2:${zone.slug}`;
  const hit = wxMemory.get(key) || store.get('sessionStorage', key);
  const partial = hit && !hit.hours.length;
  if (hit && Date.now() - hit.at < (partial ? WX_RETRY : WX_TTL)) return Promise.resolve(hit);
  const fallback = (err) => {
    if (hit && !partial && Date.now() - hit.at < WX_KEEP) return { ...hit, refreshFailed: true };
    throw err;
  };
  if (Date.now() - (wxFailedAt.get(key) ?? -Infinity) < WX_RETRY) {
    return new Promise((resolve) => resolve(fallback(new Error('forecast-retry-later'))));
  }
  if (!wxPending.has(key)) {
    const [lat, lon] = zone.pin.map((n) => n.toFixed(4));
    const job = getJSON(`https://api.weather.gov/points/${lat},${lon}`)
      .then(async ({ properties: p }) => {
        const [fc, grid] = await Promise.all([getJSON(p.forecast), getJSON(p.forecastGridData).catch(() => null)]);
        const out = digest(fc, grid);
        out.snow48 = amount(out.snow, Date.now(), Date.now() + 48 * 36e5);
        // Don't replace a recent full forecast with one that lost its hourly data.
        if (!out.hours.length && hit && !partial && Date.now() - hit.at < WX_KEEP) throw new Error('forecast-partial');
        wxFailedAt.delete(key);
        wxMemory.set(key, out);
        store.set('sessionStorage', key, out);
        return out;
      })
      .catch((err) => {
        wxFailedAt.set(key, Date.now());
        return fallback(err);
      })
      .finally(() => wxPending.delete(key));
    wxPending.set(key, job);
  }
  return wxPending.get(key);
}

/** Changes when a forecast should be redrawn: new data, a new hour or a failed refresh. */
export const forecastStamp = (w) => [w.at, Math.floor(Date.now() / 36e5), !!w.refreshFailed].join();

/**
 * Calls `refresh` every minute while the page is visible, and as soon as someone
 * returns to it or reconnects. Returns a function that stops it.
 */
export function keepFresh(refresh) {
  const tick = () => { if (document.visibilityState === 'visible') refresh(); };
  const reconnected = () => { wxFailedAt.clear(); tick(); };
  const timer = setInterval(tick, 60 * 1000);
  document.addEventListener('visibilitychange', tick);
  window.addEventListener('online', reconnected);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', tick);
    window.removeEventListener('online', reconnected);
  };
}

export const pointForecastUrl = (z) =>
  `https://forecast.weather.gov/MapClick.php?lat=${z.pin[0].toFixed(4)}&lon=${z.pin[1].toFixed(4)}`;

export const LINKS = {
  summitsNH: 'https://mountwashington.org/weather/higher-summits-forecast/',
  summitsVT: 'https://www.weather.gov/source/btv/rec/mtnDashboard.html',
  mwacForecast: 'https://www.mountwashingtonavalanchecenter.org/forecasts/#/presidential-range',
  mwacArea: 'https://www.mountwashingtonavalanchecenter.org/mwac-forecast-area/',
  roads: 'https://newengland511.org/',
  gbaObs: 'https://granitebackcountryalliance.org/backcountry-ski-conditions',
  gbaDonate: 'https://granitebackcountryalliance.org/membership',
  ctaJoin: 'https://catamounttrail.app.neoncrm.com/forms/membership',
};

// ---- Home location and drive times ---------------------------------------
let home = store.get('localStorage', 'home') || store.get('sessionStorage', 'home');
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn(home));

export const getHome = () => home;
export const onHome = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

export function clearHome() {
  home = null;
  store.del('localStorage', 'home');
  store.del('sessionStorage', 'home');
  emit();
}

export async function geocode(query) {
  const hits = await getJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us,ca&q=${encodeURIComponent(query)}`);
  if (!hits.length) throw new Error('not-found');
  return { lat: +hits[0].lat, lon: +hits[0].lon, label: hits[0].display_name.split(',').slice(0, 3).join(',') };
}

export const locate = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) return reject(new Error('unsupported'));
  navigator.geolocation.getCurrentPosition(
    (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, label: 'Your current location' }),
    reject, { timeout: 10000 });
});

/** Road drive time from `place` to every zone, from the public OSRM server. */
export async function setHome(place, zones, remember) {
  const coords = [[place.lat, place.lon], ...zones.map((z) => z.drive || z.pin)]
    .map(([lat, lon]) => `${lon.toFixed(5)},${lat.toFixed(5)}`).join(';');
  const data = await getJSON(`https://router.project-osrm.org/table/v1/driving/${coords}?sources=0&annotations=duration,distance`, 25000);
  if (data.code !== 'Ok') throw new Error('routing');
  const times = {};
  zones.forEach((z, i) => {
    const sec = data.durations[0][i + 1];
    if (sec != null) times[z.slug] = { minutes: Math.round(sec / 60), miles: Math.round(data.distances[0][i + 1] / 1609.344) };
  });
  home = { ...place, times };
  store.del('localStorage', 'home');
  store.set('sessionStorage', 'home', home);
  if (remember) store.set('localStorage', 'home', home);
  emit();
}

export const driveText = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} m`);

export function directionsUrl(zone) {
  const [lat, lon] = zone.drive || zone.pin;
  const from = home ? `&origin=${home.lat},${home.lon}` : '';
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}${from}`;
}

// ---- Daylight -------------------------------------------------------------
/** Sunrise and sunset (NOAA sunrise equation), good to a couple of minutes. */
export function daylight([lat, lon], date = new Date()) {
  const rad = Math.PI / 180;
  const noonUTC = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  const n = Math.round(noonUTC / 864e5 + 2440587.5 - 2451545.0);
  const J = n - lon / 360;
  const M = (357.5291 + 0.98560028 * J) % 360;
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
  const L = (M + C + 282.9372) % 360;
  const transit = 2451545.0 + J + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * L * rad);
  const dec = Math.asin(Math.sin(L * rad) * Math.sin(23.4397 * rad));
  const cosH = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(dec)) / (Math.cos(lat * rad) * Math.cos(dec));
  const H = Math.acos(Math.max(-1, Math.min(1, cosH))) / rad / 360;
  const toDate = (jd) => new Date((jd - 2440587.5) * 864e5);
  const rise = toDate(transit - H), set = toDate(transit + H);
  const fmt = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
  const mins = Math.round((set - rise) / 6e4);
  return { rise: fmt(rise), set: fmt(set), hours: `${Math.floor(mins / 60)} h ${mins % 60} m` };
}
