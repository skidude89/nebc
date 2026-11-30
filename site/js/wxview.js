// The zone page forecast: warnings, 48-hour totals, an hourly chart and a day-by-day outlook.
import { ahead, days, watchOuts, snowInches, waterInches, clock, hourOfDay, weekday, monthDay, loadedAt } from './wxdata.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const deg = (v) => (v == null ? '–' : `${v}°`);
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const compass = (d) => (d == null ? '' : COMPASS[Math.round(d / 45) % 8]);
const KIND_WORD = { snow: 'Snow', rain: 'Rain', ice: 'Ice' };
const kindText = (kinds) => (kinds.length ? kinds.map((k, i) => (i ? KIND_WORD[k].toLowerCase() : KIND_WORD[k])).join(' and ') : '');

function totals(w) {
  const s = ahead(w, 48);
  const stat = (label, value, note, cls = '') => `<div class="wx-stat ${cls}"><dt>${label}</dt><dd>${value ?? '–'}</dd><dd class="wx-stat__note">${note}</dd></div>`;
  return `<dl class="wx-board">
    ${stat('New snow', snowInches(s.snow), s.snow == null ? 'Amount not available' : 'Forecast, not on the ground', s.snow >= 1 ? 'wx-stat--snow' : '')}
    ${stat('Total water', waterInches(s.water), s.water == null ? 'Amount not available' : kindText(s.kinds) ? `${kindText(s.kinds)} in forecast, melted depth` : 'Rain plus melted snow')}
    ${stat('High / low', `${deg(s.high)} / ${deg(s.low)}`, s.feelsLow != null && s.feelsLow < s.low ? `Feels as cold as ${s.feelsLow}°` : 'Air temperature')}
    ${stat('Peak gust', s.gust == null ? null : `${s.gust}<small> mph</small>`, s.wind == null ? 'Gusts not available' : `Steady wind up to ${s.wind} mph`)}
  </dl>`;
}

// ---- Hourly chart: three panels on one time axis, each with its own scale --
const W = 600, LEFT = 50, RIGHT = 8;
const PANEL = { temp: [18, 112], pop: [136, 186], wind: [210, 270] };
const HEIGHT = 292;

const niceRange = (lo, hi, step) => [Math.floor(lo / step) * step, Math.max(Math.ceil(hi / step) * step, Math.floor(lo / step) * step + step)];

function chart(hs) {
  const x = (i) => LEFT + (i + 0.5) * ((W - LEFT - RIGHT) / hs.length);
  const slot = (W - LEFT - RIGHT) / hs.length;
  const scale = ([lo, hi], [top, bottom]) => (v) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
  const temps = hs.flatMap((h) => [h.temp, h.feels]).filter((v) => v != null);
  // Freezing is always on the chart.
  const tRange = niceRange(Math.min(30, ...temps), Math.max(34, ...temps), 10);
  const wRange = [0, niceRange(0, Math.max(20, ...hs.map((h) => h.gust ?? h.wind ?? 0)), 10)[1]];
  const yT = scale(tRange, PANEL.temp), yP = scale([0, 100], PANEL.pop), yW = scale(wRange, PANEL.wind);
  const line = (key, y, cls) => {
    let d = '', pen = 'M';
    hs.forEach((h, i) => {
      if (h[key] == null) { pen = 'M'; return; }
      d += `${pen}${x(i).toFixed(1)} ${y(h[key]).toFixed(1)}`;
      pen = 'L';
    });
    return `<path class="${cls}" d="${d}"/>`;
  };
  const grid = (y, values, fmt) => values.map((v) => `<line class="wx-grid" x1="${LEFT}" x2="${W - RIGHT}" y1="${y(v)}" y2="${y(v)}"/>
    <text x="${LEFT - 5}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`).join('');
  const ticks = [];
  for (let v = tRange[0]; v <= tRange[1]; v += tRange[1] - tRange[0] > 40 ? 20 : 10) if (Math.abs(v - 32) > 4) ticks.push(v);
  const marks = hs.map((h, i) => {
    const hr = hourOfDay(h.t);
    if (hr % 6 || i < 2 || i > hs.length - 2) return '';
    const midnight = hr === 0;
    return `<line class="${midnight ? 'wx-midnight' : 'wx-grid'}" x1="${x(i)}" x2="${x(i)}" y1="${PANEL.temp[0]}" y2="${PANEL.wind[1]}"/>
      <text x="${x(i)}" y="${HEIGHT - 6}" text-anchor="middle" class="${midnight ? 'wx-day' : ''}">${midnight ? weekday(h.t) : clock(h.t).replace(' ', '').toLowerCase()}</text>`;
  }).join('');
  const bars = hs.map((h, i) => {
    if (!h.pop) return '';
    const kind = h.kinds.includes('ice') ? 'ice' : h.kinds.includes('rain') ? 'rain' : h.kinds.includes('snow') ? 'snow' : 'none';
    const top = yP(h.pop);
    return `<rect class="wx-bar wx-bar--${kind}" x="${(x(i) - slot / 2 + 1).toFixed(1)}" y="${top.toFixed(1)}" width="${(slot - 2).toFixed(1)}" height="${(PANEL.pop[1] - top).toFixed(1)}" rx="1.5"/>`;
  }).join('');

  return `<svg viewBox="0 0 ${W} ${HEIGHT}" role="img" aria-label="Hourly temperature, chance of precipitation and wind for the next ${hs.length} hours. The same data by day is in the outlook below.">
    <defs><pattern id="wx-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="var(--wx-ice)"/><line x1="0" y1="0" x2="0" y2="4" stroke="var(--snow)" stroke-width="1.5"/></pattern></defs>
    <rect class="wx-below" x="${LEFT}" y="${yT(32)}" width="${W - LEFT - RIGHT}" height="${PANEL.temp[1] - yT(32)}"/>
    ${marks}
    ${grid(yT, ticks, (v) => `${v}°`)}
    <line class="wx-freeze" x1="${LEFT}" x2="${W - RIGHT}" y1="${yT(32)}" y2="${yT(32)}"/><text class="wx-day" x="${LEFT - 5}" y="${yT(32) + 4}" text-anchor="end">32°</text>
    ${line('feels', yT, 'wx-line wx-line--feels')}${line('temp', yT, 'wx-line')}
    <text class="wx-title" x="${LEFT}" y="${PANEL.temp[0] - 7}">Temperature</text>
    ${grid(yP, [0, 50, 100], (v) => `${v}%`)}${bars}
    <text class="wx-title" x="${LEFT}" y="${PANEL.pop[0] - 7}">Chance of precipitation</text>
    ${grid(yW, [0, wRange[1] / 2, wRange[1]], (v) => v)}
    ${line('gust', yW, 'wx-line wx-line--feels')}${line('wind', yW, 'wx-line')}
    <text class="wx-title" x="${LEFT}" y="${PANEL.wind[0] - 7}">Wind, mph</text>
    <line class="wx-cursor" data-wx-cursor y1="${PANEL.temp[0]}" y2="${PANEL.wind[1]}" hidden/>
    <rect data-wx-hit x="${LEFT}" y="0" width="${W - LEFT - RIGHT}" height="${HEIGHT}" fill="transparent"/>
  </svg>`;
}

const readout = (h) => [
  `<b>${weekday(h.t)} ${clock(h.t)}</b>`,
  `${h.temp}°${h.feels != null && h.feels !== h.temp ? `, feels ${h.feels}°` : ''}`,
  h.pop == null ? '' : `${h.pop}% precipitation${h.kinds.length ? ` (${kindText(h.kinds).toLowerCase()})` : ''}`,
  h.wind == null ? '' : `Wind ${compass(h.dir)} ${h.wind}${h.gust != null ? `, gusts ${h.gust}` : ''} mph`,
].filter(Boolean).map((s) => `<span>${s}</span>`).join('');

function hourly(hs) {
  if (hs.length < 2) return '';
  return `<figure class="wx-chart">
    <h3>Hour by hour</h3>
    <p class="wx-read" data-wx-read>${readout(hs[0])}</p>
    ${chart(hs)}
    <label class="wx-scrub"><span class="sr">Choose an hour</span><input type="range" min="0" max="${hs.length - 1}" value="0" data-wx-scrub></label>
    <ul class="wx-key">
      <li><i class="wx-key__line"></i>Temperature and steady wind</li><li><i class="wx-key__line wx-key__line--dash"></i>Feels like and gusts</li>
      <li><i class="wx-key__chip wx-bar--snow"></i>Snow</li><li><i class="wx-key__chip wx-bar--rain"></i>Rain, or rain mixed with snow</li>
      <li><i class="wx-key__chip wx-key__chip--ice"></i>Freezing rain or sleet</li><li><i class="wx-key__chip wx-bar--none"></i>Type not named</li>
    </ul>
  </figure>`;
}

function outlook(w) {
  const rows = days(w).map((d) => {
    const lead = d.periods.find((p) => p.day) || d.periods[0];
    const name = d.today ? 'Today' : weekday(d.t);
    // The evening's forecast explains tags the daytime summary doesn't, such as rain after dark.
    const night = d.periods.filter((p) => !p.day).pop();
    const nightLine = night && night !== lead && night.short !== lead?.short ? `<small>Night: ${esc(night.short)}</small>` : '';
    const amt = (label, v, cls = '') => `<span class="wx-day__amt ${cls}"><small>${label}</small>${v ?? '<span title="Not forecast this far out">–</span>'}</span>`;
    return `<li><details data-day="${d.key}">
      <summary>
        <span class="wx-day__name"><b>${name}</b><small>${monthDay(d.t)}</small></span>
        <span class="wx-day__sky">${esc(lead?.short || 'No summary')}${nightLine}${d.kinds.length ? `<span class="wx-tags">${d.kinds.map((k) => `<span class="wx-tag wx-tag--${k}">${KIND_WORD[k]}</span>`).join('')}</span>` : ''}</span>
        <span class="wx-day__temp"><b>${deg(d.high)}</b> ${deg(d.low)}</span>
        ${amt('Snow', snowInches(d.snow), d.snow >= 1 ? 'is-snow' : '')}
        ${amt('Water', waterInches(d.water))}
        ${amt('Gust', d.gust == null ? null : `${d.gust} mph`)}
      </summary>
      ${d.periods.length ? d.periods.map((p) => `<p><b>${esc(p.name)}.</b> ${esc(p.detail)}</p>`).join('') : '<p>No written forecast for this day.</p>'}
    </details></li>`;
  }).join('');
  return `<h3>Day by day</h3><ol class="wx-days">${rows}</ol>
    <p class="fine">Each day runs midnight to midnight, Eastern time. Today counts from now, and the last day may be partial. Water includes melted snow. A dash means there’s no figure for the whole day; amounts usually stop after about three days. Select a day for the written forecast.</p>`;
}

/** What the reader has open, picked and focused, so a refresh doesn't undo it. */
function readerState(slot) {
  const active = slot.contains(document.activeElement) ? document.activeElement : null;
  return {
    open: [...slot.querySelectorAll('details[open]')].map((d) => d.dataset.day),
    focusDay: active?.closest('details')?.dataset.day,
    focusScrub: !!active?.matches('[data-wx-scrub]'),
  };
}

function restore(slot, state) {
  for (const d of slot.querySelectorAll('details')) {
    if (state.open.includes(d.dataset.day)) d.open = true;
    if (d.dataset.day === state.focusDay) d.querySelector('summary').focus({ preventScroll: true });
  }
  if (state.focusScrub) slot.querySelector('[data-wx-scrub]')?.focus({ preventScroll: true });
}

/** Draws the forecast into `slot`, and can be called again to refresh it. */
export function renderForecast(slot, w) {
  const state = readerState(slot);
  const hs = ahead(w, 48).hours.slice(0, 48);
  const flags = watchOuts(w);
  const issued = new Date(w.updated).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const source = `<p class="fine">National Weather Service forecast, issued ${issued}.${w.elevation != null ? ` It covers a map square averaging about ${w.elevation.toLocaleString()} ft, so lower and higher ground will differ.` : ''} Loaded ${loadedAt(w)} and refreshed while this page is open. It’s a forecast, not a report of snow on the ground.</p>`;
  const stale = w.refreshFailed ? `<p class="caveat" role="status"><strong>Couldn’t get a newer forecast.</strong> This one was loaded ${loadedAt(w)}. We’ll keep trying while the page is open.</p>` : '';
  // Without hourly data, the written forecast is still worth showing.
  if (!hs.length) {
    slot.innerHTML = `${stale}<p>Hourly details didn’t load. Here’s the written forecast.</p>
      ${w.periods.slice(0, 6).map((p) => `<p><b>${esc(p.name)}.</b> ${esc(p.detail)}</p>`).join('')}${source}`;
    return;
  }
  slot.innerHTML = `
    ${stale}
    ${flags.length ? `<ul class="wx-flags">${flags.map((f) => `<li class="wx-flag wx-flag--${f.kind}"><b>${f.title}</b><span>${f.text}</span></li>`).join('')}</ul>` : ''}
    <h3>Next 48 hours</h3>
    ${totals(w)}
    ${hourly(hs)}
    ${outlook(w)}
    ${source}`;
  restore(slot, state);

  const svg = slot.querySelector('.wx-chart svg');
  if (!svg) return;
  const read = slot.querySelector('[data-wx-read]'), scrub = slot.querySelector('[data-wx-scrub]'), cursor = svg.querySelector('[data-wx-cursor]');
  const slotW = (W - LEFT - RIGHT) / hs.length;
  const show = (i) => {
    const cx = LEFT + (i + 0.5) * slotW;
    cursor.setAttribute('x1', cx);
    cursor.setAttribute('x2', cx);
    cursor.removeAttribute('hidden');
    read.innerHTML = readout(hs[i]);
    scrub.value = i;
    scrub.setAttribute('aria-valuetext', read.textContent);
  };
  // The chosen hour is kept by its time, because a refresh can shift the chart.
  const pick = (i) => { slot.dataset.hour = hs[i].t; show(i); };
  const point = (e) => {
    const box = svg.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    pick(Math.max(0, Math.min(hs.length - 1, Math.floor((px - LEFT) / slotW))));
  };
  svg.addEventListener('pointermove', point);
  svg.addEventListener('pointerdown', point);
  scrub.addEventListener('input', () => pick(+scrub.value));
  const picked = hs.findIndex((h) => String(h.t) === slot.dataset.hour);
  if (picked >= 0) show(picked);
}
