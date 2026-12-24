/* landing.js — home page behaviour. The content lives in index.html.
   Depends on js/api.js, js/apps.js and js/vendor/gsap.min.js.                 */

// ── Signed in or not ─────────────────────────────────────────────────────────
// Elements marked data-auth="in" / "out" are shown to match. The flag decides
// what to draw first; the server then confirms it.
function showButtons(signedIn) {
  document.querySelectorAll('[data-auth]').forEach(el => {
    el.hidden = (el.dataset.auth === 'in') !== signedIn;
  });
}
showButtons(RC.hasSignedInHint());
if (RC.hasSignedInHint()) RC.tryAuth().then(user => showButtons(Boolean(user)));

// ── Latest versions and download links ───────────────────────────────────────
RCApps.releases().then(all => {
  document.querySelectorAll('[data-version]').forEach(el => {
    const release = all[el.dataset.version];
    if (release) el.textContent = `v${release.version}`;
  });
  document.querySelectorAll('[data-download]').forEach(el => {
    const release = all[el.dataset.download];
    if (release) el.href = release.downloadUrl;
  });
});

// ── Motion ───────────────────────────────────────────────────────────────────
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// The web behind the page: spokes and sagging rings.
const web = document.getElementById('web');
const SPOKES = 14;
const RINGS = [70, 130, 200, 270, 340, 420, 500];
const point = (i, r) => [Math.cos(i / SPOKES * Math.PI * 2) * r, Math.sin(i / SPOKES * Math.PI * 2) * r];
const shape = (tag, attrs) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
  web.append(el);
  return el;
};
const strands = [];
for (let i = 0; i < SPOKES; i++) {
  const [x, y] = point(i, 540);
  strands.push(shape('line', { x1: 0, y1: 0, x2: x, y2: y }));
}
for (const r of RINGS) {
  let d = `M ${point(0, r)}`;
  for (let i = 1; i <= SPOKES; i++) d += ` Q ${point(i - 0.5, r * 0.88)} ${point(i, r)}`;
  strands.push(shape('path', { d }));
}
const beads = [2, 5, 9, 12].map((i, n) => {
  const [cx, cy] = point(i, RINGS[2 + n % 3]);
  return shape('circle', { r: 4, cx, cy });
});

// Short example readouts under the two main screenshots, typed out.
document.querySelectorAll('.readout pre').forEach(el => {
  const lines = el.textContent.trim().split('\n').map(line => line.trim());
  if (calm) { el.textContent = lines.join('\n'); return; }
  let line = 0, ch = 0;
  el.textContent = '';
  (function type() {
    if (line === lines.length) {
      setTimeout(() => { line = ch = 0; el.textContent = ''; type(); }, 3500);
      return;
    }
    el.textContent += lines[line][ch++];
    if (ch >= lines[line].length) { el.textContent += '\n'; line++; ch = 0; setTimeout(type, 500); }
    else setTimeout(type, 28);
  })();
});

if (!calm && window.gsap) {
  strands.forEach((s, i) => {
    const length = s.getTotalLength();
    gsap.fromTo(s, { strokeDasharray: length, strokeDashoffset: length }, { strokeDashoffset: 0, duration: 1.4, delay: i * 0.06, ease: 'power2.out' });
  });
  gsap.to(web, { rotation: 360, duration: 240, repeat: -1, ease: 'none', transformOrigin: '50% 50%' });
  gsap.to(beads, { opacity: 0.25, duration: 1.3, stagger: 0.4, repeat: -1, yoyo: true });
  gsap.from('.intro', { y: 34, opacity: 0, duration: 0.9, stagger: 0.16, delay: 0.35, ease: 'power3.out', clearProps: 'transform' });

  const seen = new IntersectionObserver(entries => entries.filter(e => e.isIntersecting).forEach((e, i) => {
    gsap.to(e.target, { y: 0, opacity: 1, duration: 0.8, delay: i * 0.12, ease: 'power3.out' });
    seen.unobserve(e.target);
  }), { threshold: 0.12 });
  document.querySelectorAll('.reveal').forEach(el => { gsap.set(el, { y: 40, opacity: 0 }); seen.observe(el); });

  // The smaller cards lean toward a mouse pointer.
  document.querySelectorAll('.card').forEach(card => {
    card.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const box = card.getBoundingClientRect();
      gsap.to(card, { rotateY: ((e.clientX - box.left) / box.width - 0.5) * 5, rotateX: -((e.clientY - box.top) / box.height - 0.5) * 5, transformPerspective: 900, duration: 0.4 });
    });
    card.addEventListener('pointerleave', () => gsap.to(card, { rotateX: 0, rotateY: 0, duration: 0.6 }));
  });
}
