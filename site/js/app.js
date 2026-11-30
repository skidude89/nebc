import { homeView, zoneView, trailView, scaleView, aboutView } from './views.js';

const root = document.getElementById('app');
let data, cleanup = () => {};

function route() {
  const [page, slug, trailSlug] = location.hash.replace(/^#\/?/, '').split('/');
  cleanup();
  document.body.dataset.page = page || 'home';
  const zone = data.zones.find((z) => z.slug === slug);
  const trail = zone?.trails.find((t) => t.slug === trailSlug);
  let view = homeView, title = 'Find today’s hill';
  const ctx = { zones: data.zones, built: data.built, zone, trail };

  if (page === 'zone' && zone) {
    if (trail) { view = trailView; title = `${trail.name}, ${zone.name}`; }
    else { view = zoneView; title = zone.name; }
  } else if (page === 'scale') { view = scaleView; title = 'Pitch scale'; }
  else if (page === 'about') { view = aboutView; title = 'Sources and gaps'; }
  else document.body.dataset.page = 'home';

  document.title = `${title} | New England Backcountry`;
  for (const a of document.querySelectorAll('.nav a')) {
    a.toggleAttribute('aria-current', a.dataset.nav === (document.body.dataset.page === 'zone' ? 'home' : document.body.dataset.page));
  }
  window.scrollTo(0, 0);
  cleanup = view(root, ctx);
}

fetch('data/zones.json')
  .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then((d) => { data = d; window.addEventListener('hashchange', route); route(); })
  .catch((err) => {
    console.error(err);
    root.innerHTML = '<p class="page">The zone data didn’t load. Serve the <code>site</code> folder with <code>python -m http.server</code> instead of opening the file directly, then reload.</p>';
  });

document.querySelector('.skip').addEventListener('click', (e) => { e.preventDefault(); root.focus(); });
