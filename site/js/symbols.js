// The site-wide map symbols. The map and its legend both draw from here, so they can't drift apart.
// Markers: shape = kind of place, fill = steepest mapped pitch. Lines: pattern = kind of line.
import { RATINGS, ratingFor } from './ratings.js';

export const INK = '#3A2417';
export const CASING = '#FFF8E4';
export const UNRATED = '#6D5A47';

const MOUNTAIN = '<path class="marker__glyph" d="M10 26 17 14l3.2 5.2L23 15.5 30 26z"/>';
const QUESTION = '<text class="marker__glyph" x="20" y="26.5" text-anchor="middle">?</text>';
const HOUSE = '<path class="marker__glyph" d="M11 20 20 12l9 8h-2.5v8h-4.5v-5h-4v5h-4.5v-8z"/>';

const CIRCLE = 'M20 5a15 15 0 1 1 0 30a15 15 0 1 1 0-30z';

export const KINDS = {
  glade: { label: 'GBA glade zone', shape: CIRCLE, glyph: MOUNTAIN },
  ccc: { label: 'Historic CCC trail', shape: 'M10 6h20a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V10a4 4 0 0 1 4-4z', glyph: MOUNTAIN },
  tour: { label: 'Guidebook tour', shape: 'M12 5h16l9 15-9 15H12L3 20z', glyph: MOUNTAIN },
  cta: { label: 'CTA chapter zone', shape: 'M20 3l17 13-6.5 20h-21L3 16z', glyph: MOUNTAIN },
  pin: { label: 'Unconfirmed listing', shape: CIRCLE, glyph: QUESTION, dashed: true },
};

const svg = ({ shape, glyph, dashed }, fill) => `<svg class="marker${dashed ? ' marker--dashed' : ''}" viewBox="0 0 40 40" aria-hidden="true">
  <path class="marker__halo" d="${shape}"/><path class="marker__edge" d="${shape}"/><path class="marker__body" d="${shape}" style="fill:${fill}"/>${glyph}</svg>`;

export const markerSvg = (kind, rating) => svg(KINDS[kind], rating ? ratingFor(rating).color : UNRATED);
export const homeSvg = () => svg({ shape: CIRCLE, glyph: HOUSE }, '#2B1A10');

// `dash` is in multiples of the line width, as MapLibre measures it.
export const LINES = {
  down: { label: 'Descent line, coloured by rating', width: 4, casing: 7 },
  up: { label: 'Skin track (uphill)', color: INK, width: 2.6, dash: [2.2, 1.4], casing: 6 },
  sketch: { label: 'Rough sketch, unrated', color: '#6B2D8C', width: 3.4, dash: [0.2, 1.8], cap: 'round' },
  path: { label: 'Other path or track', color: '#7A5537', width: 1, dash: [1.5, 2.5], opacity: 0.55 },
  slopeArea: { label: 'Edge of slope shading', color: INK, width: 2, dash: [5, 3] },
};

const stroke = (color, width, { dash, cap } = {}) =>
  `<path d="M2 7H38" stroke="${color}" stroke-width="${width}" stroke-linecap="${cap || 'butt'}"${dash ? ` stroke-dasharray="${dash.map((d) => (d * width).toFixed(1)).join(' ')}"` : ''}/>`;

function lineSwatch(key) {
  const l = LINES[key];
  const casing = l.casing ? stroke(CASING, l.casing) : '';
  // A descent line has no colour of its own, so its swatch steps through the rating colours.
  const body = l.color ? stroke(l.color, l.width, l)
    : RATINGS.map((r, i) => `<path d="M${2 + i * 7.2} 7h7.2" stroke="${r.color}" stroke-width="${l.width}"/>`).join('');
  return `<svg class="key__line" viewBox="0 0 40 14" aria-hidden="true" opacity="${l.opacity ?? 1}">${casing}${body}</svg>`;
}

const item = (swatch, label) => `<li>${swatch}<span>${label}</span></li>`;
const group = (title, items) => (items.length ? `<h4>${title}</h4><ul>${items.join('')}</ul>` : '');

/**
 * Legend contents for one map, listing only what that map can show.
 * `kinds` are the marker kinds present; `lines` are keys of LINES.
 */
export function legendHtml({ kinds = [], lines = [], home = false, cursor = false }) {
  const places = Object.keys(KINDS).filter((k) => kinds.includes(k))
    .map((k) => item(markerSvg(k), KINDS[k].label));
  if (home) places.push(item(homeSvg(), 'Your starting point'));
  if (cursor) places.push(item('<i class="pin-cursor"></i>', 'Your place on the profile'));
  const routes = Object.keys(LINES).filter((k) => lines.includes(k))
    .map((k) => item(lineSwatch(k), LINES[k].label));
  const colours = RATINGS.map((r) => item(`<i class="key__chip" style="background:${r.color}"></i>`, r.name));
  // Only markers can be unrated; every descent line has a rating.
  if (kinds.length) colours.push(item(`<i class="key__chip" style="background:${UNRATED}"></i>`, 'Not yet rated'));
  const rated = kinds.length || lines.includes('down');
  const subject = kinds.length ? 'A marker takes the colour of the steepest mapped line.' : 'A line’s colour comes from its steepest 200 ft.';
  return `${group(kinds.length || home ? 'Places' : 'Markers', places)}
    ${rated ? `${group('Pitch colours', colours)}<p>${subject} It may not cover all the terrain, and it isn’t an avalanche rating.</p>` : ''}
    ${group('Lines', [...routes, item('<b class="key__peak">▲</b>', 'Summit')])}`;
}
