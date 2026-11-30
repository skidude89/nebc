import { RATINGS, ratingFor } from './ratings.js';

export const SECTORS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const SECTOR_NAMES = { N: 'north', NE: 'northeast', E: 'east', SE: 'southeast', S: 'south', SW: 'southwest', W: 'west', NW: 'northwest' };

/** Eight-petal aspect rose. `shares` is percent of mapped ground facing each way. */
export function aspectRose(shares, size = 220) {
  const mid = 50, R = 36;
  const max = Math.max(...Object.values(shares), 1);
  const point = (deg, r) => `${(mid + r * Math.sin((deg * Math.PI) / 180)).toFixed(2)} ${(mid - r * Math.cos((deg * Math.PI) / 180)).toFixed(2)}`;
  const petals = SECTORS.map((s, i) => {
    const r = R * Math.sqrt(shares[s] / max);
    const a = i * 45 - 20, b = i * 45 + 20;
    return r < 0.5 ? '' : `<path class="rose__petal" d="M${mid} ${mid} L${point(a, r)} A${r} ${r} 0 0 1 ${point(b, r)} Z"><title>${SECTOR_NAMES[s]}: ${shares[s]}%</title></path>`;
  }).join('');
  const labels = SECTORS.map((s, i) => {
    const [x, y] = point(i * 45, 44).split(' ');
    return `<text x="${x}" y="${y}" class="${s.length === 1 ? 'rose__card' : ''}">${s}</text>`;
  }).join('');
  const top = SECTORS.filter((s) => shares[s] >= 5).sort((a, b) => shares[b] - shares[a]);
  const summary = top.map((s) => `${shares[s]}% ${SECTOR_NAMES[s]}`).join(', ');
  return `<svg class="rose" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="Aspect: ${summary}">
    <circle cx="50" cy="50" r="${R}" class="rose__ring"/><circle cx="50" cy="50" r="${R / 2}" class="rose__ring"/>
    ${petals}${labels}</svg>`;
}

/** One sentence on what the dominant aspect usually means for snow in New England. */
export function aspectNote(faces) {
  if (['N', 'NE'].includes(faces)) return 'North and northeast slopes get the least sun, so they usually hold cold snow longest.';
  if (['NW', 'W'].includes(faces)) return 'West and northwest slopes often face the prevailing wind, which can strip or firm up exposed snow.';
  if (['E', 'SE'].includes(faces)) return 'East and southeast slopes get morning sun and often sit downwind, where snow collects and can form slabs.';
  return 'South and southwest slopes get the most sun. They soften first on warm days and can crust after a refreeze.';
}

/** Elevation profile, with the ground under it coloured by terrain slope. */
export function profileChart(trail) {
  const W = 720, H = 260, L = 52, R = 12, T = 14, B = 30;
  const pts = trail.profile;
  const maxX = pts[pts.length - 1][0] || 0.01;
  const ys = pts.map((p) => p[1]);
  const lo = Math.floor((Math.min(...ys) - 40) / 100) * 100;
  const hi = Math.ceil((Math.max(...ys) + 40) / 100) * 100;
  const x = (v) => L + (v / maxX) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const bands = pts.slice(1).map((p, i) => {
    const a = pts[i];
    const c = ratingFor((a[2] + p[2]) / 2).color;
    return `<path d="M${x(a[0])} ${y(a[1])} L${x(p[0]) + 0.6} ${y(p[1])} L${x(p[0]) + 0.6} ${H - B} L${x(a[0])} ${H - B}Z" fill="${c}"/>`;
  }).join('');
  const step = Math.max(100, Math.ceil((hi - lo) / 5 / 100) * 100);
  let grid = '';
  for (let v = lo; v <= hi; v += step) {
    grid += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="profile__grid"/><text x="${L - 6}" y="${y(v) + 3.5}" text-anchor="end">${v.toLocaleString()}</text>`;
  }
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) =>
    `<text x="${x(maxX * f)}" y="${H - 10}" text-anchor="${f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}">${(maxX * f).toFixed(2)} mi</text>`).join('');
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join('');
  const key = RATINGS.map((r) => `<li><i style="background:${r.color}"></i>${r.name}</li>`).join('');
  return `<figure class="profile">
    <svg viewBox="0 0 ${W} ${H}" data-l="${L}" data-r="${R}" data-max="${maxX}" role="img"
      aria-label="Elevation profile from ${trail.top} to ${trail.base} feet over ${trail.miles} miles">
      ${grid}${bands}<path d="${line}" class="profile__line"/>${ticks}
      <line class="profile__cursor" y1="${T}" y2="${H - B}" x1="-10" x2="-10"/>
    </svg>
    <p class="profile__read" aria-live="off">Point at the profile to follow it on the map.</p>
    <figcaption>Shape: elevation in feet, top at left. Colour: angle of the ground under the line.</figcaption>
    <ul class="scale-key">${key}</ul>
  </figure>`;
}

/** Links pointer position on the profile to a callback with the matching map coordinate. */
export function wireProfile(root, trail, onMove) {
  const svg = root.querySelector('.profile svg');
  if (!svg) return;
  const read = root.querySelector('.profile__read');
  const cursor = svg.querySelector('.profile__cursor');
  const L = +svg.dataset.l, R = +svg.dataset.r, maxX = +svg.dataset.max;
  svg.addEventListener('pointermove', (e) => {
    const box = svg.getBoundingClientRect();
    const sx = ((e.clientX - box.left) / box.width) * 720;
    const miles = Math.max(0, Math.min(1, (sx - L) / (720 - L - R))) * maxX;
    const p = trail.profile.reduce((best, q) => (Math.abs(q[0] - miles) < Math.abs(best[0] - miles) ? q : best));
    const cx = L + (p[0] / maxX) * (720 - L - R);
    cursor.setAttribute('x1', cx);
    cursor.setAttribute('x2', cx);
    read.textContent = `${p[0].toFixed(2)} mi from the top: ${p[1].toLocaleString()} ft, ground angle about ${Math.round(p[2])}°`;
    onMove(trail.line[Math.round((p[0] / maxX) * (trail.line.length - 1))]);
  });
}
