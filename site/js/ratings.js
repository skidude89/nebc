// The site-wide pitch standard. Every steepness label, colour and map shade comes from here.
// A line is rated by its steepest sustained pitch: the steepest 60 m (about 200 ft) stretch along it.
export const RATINGS = [
  { level: 1, key: 'mellow',   name: 'Mellow',     min: 0,  max: 15, color: '#5E8C61', rgb: [94, 140, 97],
    feel: 'Rolling, kid-friendly angle. In deep snow you may need to keep your speed up.',
    resort: 'Roughly an easy to lower-intermediate groomer' },
  { level: 2, key: 'moderate', name: 'Moderate',   min: 15, max: 22, color: '#E0A526', rgb: [224, 165, 38],
    feel: 'The sweet spot for touring. Steady turns with room to recover.',
    resort: 'Roughly an intermediate to upper-intermediate pitch' },
  { level: 3, key: 'steep',    name: 'Steep',      min: 22, max: 28, color: '#DD6B20', rgb: [221, 107, 32],
    feel: 'You need confident turns, especially between trees.',
    resort: 'Roughly a resort black diamond' },
  { level: 4, key: 'very',     name: 'Very steep', min: 28, max: 35, color: '#B23A24', rgb: [178, 58, 36],
    feel: 'Committing. A fall can carry. These angles reach into avalanche terrain.',
    resort: 'Steeper than most resort black diamonds' },
  { level: 5, key: 'extreme',  name: 'Extreme',    min: 35, max: 90, color: '#5B1F2A', rgb: [91, 31, 42],
    feel: 'No-fall character. Prime slab-avalanche angles when the snowpack allows.',
    resort: 'Double-black terrain and beyond' },
];

export const ratingFor = (deg) => RATINGS.find((r) => deg < r.max) || RATINGS[RATINGS.length - 1];

export const rangeText = (r) =>
  r.min === 0 ? `under ${r.max}°` : r.max === 90 ? `${r.min}° and up` : `${r.min}° to ${r.max}°`;

/** Five rising bars; filled bars give the level without relying on colour. */
export function badge(deg, { label = true } = {}) {
  if (deg == null) {
    return `<span class="rating rating--none"><span class="rating__bars" aria-hidden="true">${'<i></i>'.repeat(5)}</span>${label ? 'Not yet rated' : ''}</span>`;
  }
  const r = ratingFor(deg);
  const bars = [1, 2, 3, 4, 5].map((i) => `<i class="${i <= r.level ? 'on' : ''}"></i>`).join('');
  return `<span class="rating" style="--c:${r.color}" title="${r.name}: ${rangeText(r)}"><span class="rating__bars" aria-hidden="true">${bars}</span>${label ? r.name : `<span class="sr">${r.name}</span>`}</span>`;
}
