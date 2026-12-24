/* landing.js — Ronin Citadel landing page rendering
   Depends on: js/landing-config.js (PAGE_CONFIG must be loaded first)
   Reads PAGE_CONFIG and builds all dynamic DOM on page load.                 */

// ── Render navbar ────────────────────────────────────────────────────────────
const navLogo = document.getElementById('navLogo');
navLogo.innerHTML = `<img class="logo-icon" src="${PAGE_CONFIG.logoIcon}" alt="Ronin Citadel Logo">`;

document.getElementById('navTitle').textContent = PAGE_CONFIG.navTitle;

const navActionsEl = document.getElementById('navActions');
PAGE_CONFIG.navLinks.forEach(link => {
  const a = document.createElement('a');
  a.href = link.href;
  a.className = `btn btn-${link.style}`;
  a.textContent = link.label;
  navActionsEl.appendChild(a);
});

// ── Render hero ──────────────────────────────────────────────────────────────
const { hero } = PAGE_CONFIG;
document.getElementById('hero').innerHTML = `
  <div class="hero-eyebrow">${hero.eyebrow}</div>
  <h1 class="hero-title">
    ${hero.titleLine1}<br>
    <span>${hero.titleHighlight}</span>
  </h1>
  <p class="hero-sub">${hero.subtitle}</p>
  <p class="hero-sub-highlight">${hero.subtitleHighlight}</p>
  <div class="hero-actions">
    ${hero.cta.map(c => `<a href="${c.href}" class="btn btn-${c.style}">${c.label}</a>`).join('')}
  </div>
`;

// ── Render guide banner ──────────────────────────────────────────────────────
const { guide } = PAGE_CONFIG;
const guideBannerEl = document.getElementById('guideBanner');
if (guideBannerEl && guide) {
  const banner = document.createElement('div');
  banner.className = 'guide-banner';
  banner.id = 'card-setup';
  banner.addEventListener('click', () => { window.location = guide.href; });
  banner.innerHTML = `
    <div class="guide-banner-left">
      <div class="guide-banner-icon">${guide.icon}</div>
      <div class="guide-banner-text">
        <div class="guide-banner-eyebrow">${guide.eyebrow}</div>
        <h2 class="guide-banner-title">${guide.title}</h2>
        <p class="guide-banner-desc">${guide.desc}</p>
        <div class="guide-banner-tags">
          ${guide.tags.map(t => `<span class="guide-tag">${t}</span>`).join('')}
        </div>
      </div>
    </div>
    <div class="guide-banner-right">
      <ol class="guide-steps-preview">
        ${guide.steps.map(s => `<li>${s}</li>`).join('')}
      </ol>
      <a href="${guide.href}" class="btn btn-primary guide-banner-cta" onclick="event.stopPropagation()">
        Begin Setup Guide →
      </a>
    </div>
  `;
  guideBannerEl.appendChild(banner);
}

// ── Render feature sidebar list ──────────────────────────────────────────────
const listEl = document.getElementById('featureList');
PAGE_CONFIG.featureList.forEach((item, i) => {
  const li = document.createElement('li');
  li.className = 'feature-item' + (i === 0 ? ' active' : '');
  li.dataset.card = item.card;
  li.textContent = item.label;
  li.tabIndex = 0;
  li.setAttribute('role', 'button');
  listEl.appendChild(li);
});

// ── Render feature cards ─────────────────────────────────────────────────────
const cardsEl = document.getElementById('featureCards');
PAGE_CONFIG.cards.forEach(card => {
  // A real link, so it can be tabbed to and opened in a new tab.
  const div = document.createElement(card.href ? 'a' : 'div');
  div.className = 'feature-card';
  div.id = 'card-' + card.id;
  if (card.href) div.href = card.href;

  const imgStyle = card.img ? ` style="background-image:url('${card.img}')"` : '';
  div.innerHTML = `
    <div class="card-img"${imgStyle}></div>
    <div class="card-icon-wrap">
      <span class="card-icon-large">${card.icon}</span>
    </div>
    <div class="card-body">
      ${card.badge   ? `<span class="card-badge">${card.badge}</span>` : ''}
      ${card.eyebrow ? `<div class="card-eyebrow">${card.eyebrow}</div>` : ''}
      <h2 class="card-title">${card.title}</h2>
      <p class="card-desc">${card.desc}</p>
      <div class="card-tags">${card.tags.map(t => `<span class="tag">${t}</span>`).join('')}</div>
    </div>
  `;
  cardsEl.appendChild(div);
});

// ── Sidebar → scroll-to-card ─────────────────────────────────────────────────
listEl.addEventListener('click', e => {
  const item = e.target.closest('.feature-item[data-card]');
  if (!item) return;
  document.querySelectorAll('.feature-item').forEach(el => el.classList.remove('active'));
  item.classList.add('active');
  const card = document.getElementById('card-' + item.dataset.card);
  if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
});

listEl.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  e.target.click();
});

// ── Search filter ────────────────────────────────────────────────────────────
const searchInput = document.getElementById('searchInput');
searchInput.setAttribute('aria-label', 'Search features');
searchInput.addEventListener('keydown', e => { if (e.key === 'Enter') filterCards(); });

function filterCards() {
  const q = searchInput.value.toLowerCase().trim();
  document.querySelectorAll('.feature-card').forEach(card => {
    card.style.display = !q || card.textContent.toLowerCase().includes(q) ? '' : 'none';
  });
}
