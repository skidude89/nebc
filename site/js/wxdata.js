// Turns National Weather Service responses into what the site shows. No fetching or DOM here.
const HOUR = 36e5;

/** [start, end] in ms for an ISO 8601 interval such as "2026-01-01T06:00:00+00:00/PT6H". */
function interval(validTime) {
  const [start, dur] = validTime.split('/');
  const m = dur.match(/P(?:(\d+)D)?(?:T(?:(\d+)H)?)?/);
  const from = new Date(start).getTime();
  return [from, from + ((+m[1] || 0) * 24 + (+m[2] || 0)) * HOUR];
}
const spans = (series) => (series?.values || []).map(({ validTime, value }) => [...interval(validTime), value]);
const valueAt = (list, t) => list.find(([a, b]) => a <= t && t < b)?.[2] ?? null;

const toF = (c) => (c == null ? null : Math.round(c * 9 / 5 + 32));
const toMph = (kmh) => (kmh == null ? null : Math.round(kmh * 0.621371));

const KIND = {
  snow: 'snow', snow_showers: 'snow', rain: 'rain', rain_showers: 'rain', drizzle: 'rain', thunderstorms: 'rain',
  freezing_rain: 'ice', freezing_drizzle: 'ice', sleet: 'ice',
};

/** Which kinds of precipitation an NWS "weather" entry names, e.g. ['rain', 'snow']. */
const kindsOf = (entries) => [...new Set((entries || []).map((e) => KIND[e.weather]).filter(Boolean))];

/** The compact, storable form of a forecast. Hours without data hold null, never zero. */
export function digest(fc, grid) {
  const g = grid?.properties;
  const hours = [];
  if (g) {
    const s = Object.fromEntries(['temperature', 'apparentTemperature', 'windSpeed', 'windGust', 'windDirection', 'probabilityOfPrecipitation', 'weather']
      .map((k) => [k, spans(g[k])]));
    const first = Math.floor(Date.now() / HOUR) * HOUR;
    for (let t = first; t < first + 8 * 24 * HOUR; t += HOUR) {
      const temp = toF(valueAt(s.temperature, t));
      if (temp == null) continue;
      hours.push({
        t, temp,
        feels: toF(valueAt(s.apparentTemperature, t)),
        wind: toMph(valueAt(s.windSpeed, t)),
        gust: toMph(valueAt(s.windGust, t)),
        dir: valueAt(s.windDirection, t),
        pop: valueAt(s.probabilityOfPrecipitation, t),
        kinds: kindsOf(valueAt(s.weather, t)),
      });
    }
  }
  const elev = g?.elevation?.value;
  return {
    at: Date.now(),
    updated: fc.properties.updateTime,
    elevation: elev == null ? null : Math.round(elev * 3.28084),
    periods: fc.properties.periods.map((x) => ({
      name: x.name, start: x.startTime, temp: x.temperature, unit: x.temperatureUnit, wind: `${x.windSpeed} ${x.windDirection}`,
      short: x.shortForecast, detail: x.detailedForecast, day: x.isDaytime,
    })),
    hours,
    snow: spans(g?.snowfallAmount),
    water: spans(g?.quantitativePrecipitation),
  };
}

/**
 * Inches falling between `from` and `to`, prorating partial intervals.
 * Null unless the series reaches `to`, so a short series never reads as a dry spell.
 */
export function amount(series, from, to) {
  if (!series?.length || series[series.length - 1][1] < to) return null;
  const mm = series.reduce((sum, [a, b, v]) => sum + (v || 0) * (Math.max(0, Math.min(b, to) - Math.max(a, from)) / (b - a)), 0);
  return mm / 25.4;
}

const range = (list, key, pick) => {
  const v = list.map((h) => h[key]).filter((x) => x != null);
  return v.length ? pick(...v) : null;
};

/** Totals and extremes for the hours from `from` up to `to`. */
export function summarize(w, from, to) {
  const hs = w.hours.filter((h) => h.t + HOUR > from && h.t < to);
  return {
    hours: hs,
    high: range(hs, 'temp', Math.max),
    low: range(hs, 'temp', Math.min),
    feelsLow: range(hs, 'feels', Math.min),
    gust: range(hs, 'gust', Math.max),
    wind: range(hs, 'wind', Math.max),
    pop: range(hs, 'pop', Math.max),
    kinds: ['snow', 'rain', 'ice'].filter((k) => hs.some((h) => h.kinds.includes(k))),
    snow: amount(w.snow, from, to),
    water: amount(w.water, from, to),
  };
}

export const ahead = (w, n, now = Date.now()) => summarize(w, now, now + n * HOUR);

const zoned = (t, opts) => new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', ...opts });
export const dayKey = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
export const weekday = (t, style = 'short') => zoned(t, { weekday: style });
export const clock = (t) => zoned(t, { hour: 'numeric' });
export const hourOfDay = (t) => +zoned(t, { hour: '2-digit', hourCycle: 'h23' });
export const monthDay = (t) => zoned(t, { month: 'short', day: 'numeric' });
/** When a forecast was fetched, e.g. "Mon 6:05 AM". */
export const loadedAt = (w) => zoned(w.at, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

/** One entry per calendar day (Eastern time), today first and counted from now. */
export function days(w, now = Date.now(), count = 7) {
  const groups = new Map();
  for (const h of w.hours) {
    if (h.t + HOUR <= now) continue;
    const k = dayKey(h.t);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(h);
  }
  return [...groups].slice(0, count).map(([key, hs], i) => {
    const from = Math.max(now, hs[0].t), to = hs[hs.length - 1].t + HOUR;
    const periods = w.periods.filter((p) => dayKey(p.start) === key);
    return { key, t: hs[0].t, today: i === 0 && key === dayKey(now), partialDay: i > 0 && hs.length < 23, periods, ...summarize(w, from, to) };
  });
}

/** "6″", "Under 1″", "0″" for snow; hundredths for water. Null stays null. */
export const snowInches = (v) => (v == null ? null : v < 0.1 ? '0″' : v < 1 ? 'Under 1″' : `${Math.round(v)}″`);
export const waterInches = (v) => (v == null ? null : v < 0.01 ? '0″' : `${v.toFixed(2)}″`);

/**
 * Plain facts from the next 48 hours that change what the snow will be like.
 * These describe the forecast. They never say whether it's safe to go.
 */
export function watchOuts(w, now = Date.now()) {
  const s = ahead(w, 48, now);
  const out = [];
  const firstWith = (k) => s.hours.find((h) => h.kinds.includes(k));
  const when = (h) => (dayKey(h.t) === dayKey(now) ? 'today' : weekday(h.t, 'long'));
  const rain = firstWith('rain'), ice = firstWith('ice');
  if (rain) out.push({ kind: 'rain', short: 'Rain in forecast', title: `Rain in the forecast ${when(rain)}`, text: `First around ${clock(rain.t)}, as high as ${Math.max(...s.hours.map((h) => h.temp))}° in the next 48 hours.` });
  if (ice) out.push({ kind: 'ice', short: 'Ice in forecast', title: `Freezing rain or sleet in the forecast ${when(ice)}`, text: `First around ${clock(ice.t)}. Expect icy roads and surfaces.` });
  // A thaw followed by a hard freeze leaves a crust.
  const thaw = s.hours.findIndex((h) => h.temp >= 35);
  const cold = thaw < 0 ? [] : s.hours.slice(thaw).filter((h) => h.temp <= 28);
  if (cold.length) {
    const warm = Math.max(...s.hours.slice(thaw).filter((h) => h.t < cold[0].t).map((h) => h.temp));
    out.push({ kind: 'freeze', short: 'Thaw, then freeze', title: 'Thaw, then a freeze', text: `Up to ${warm}°, then down to ${Math.min(...cold.map((h) => h.temp))}°. Wet snow is likely to set up as crust.` });
  }
  if (s.gust >= 35) {
    const peak = s.hours.find((h) => h.gust === s.gust);
    out.push({ kind: 'wind', short: `Gusts to ${s.gust} mph`, title: `Gusts to ${s.gust} mph ${when(peak)}`, text: 'Ridges and open ground are often windier than this forecast.' });
  }
  return out;
}
