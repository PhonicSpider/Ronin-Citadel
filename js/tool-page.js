/* tool-page.js — Ronin Citadel tool detail page renderer
   Depends on: js/tool-page-config.js (SITE must be loaded first)
   Builds the page from data/tools.json. The server reads the same file to send
   each page with its title and text already in it (backend lib/toolPages.js),
   so edit the words there and nowhere else.
   Each entry: type 'app' (downloadable) or 'feature' (part of the portal);
   img is an optional hero photo; iconImg is a logo shown in place of the emoji; screenshots are { src, caption };
   a feature may also have an img.               */

// ── Resolve tool from URL ─────────────────────────────────────────────────────
// Reads the last URL segment: /{slug} (production, e.g. /disk-manager) or
// ?id={slug} (local preview fallback, e.g. tool.html?id=disk).
const SLUG_TO_ID = {
  // Canonical single-segment live URLs (see Caddyfile @tools matcher)
  'disk-manager':       'disk',
  'server-manager':     'rsm',
  'system-health':      'vitals',
  'private':            'vitals',
  'firewall':           'portier',
  'forge':              'forge',
  'live-console':       'console',
  'resource-monitor':   'monitor',
  'role-based-access':  'roles',
  'two-factor-auth':    '2fa',
  'team-management':    'team',
  'remote-access':      'remote',
  // Legacy brand slugs — kept as aliases so old links still resolve
  'ronin-server-manager': 'rsm',
  'ronin-private':      'vitals',
  'ronin-portier':      'portier',
  'ronin-disk-manager': 'disk',
  'ronin-forge':        'forge',
  'cpu-ram-monitor':    'monitor',
  // short IDs also accepted directly (used by the local ?id= preview)
  'rsm': 'rsm', 'private': 'vitals', 'portier': 'portier', 'disk': 'disk', 'forge': 'forge',
  'console': 'console', 'monitor': 'monitor', 'roles': 'roles',
  '2fa': '2fa', 'team': 'team', 'remote': 'remote',
};

const urlSegment = window.location.pathname.split('/').filter(Boolean).pop() ?? '';
const queryId    = new URLSearchParams(window.location.search).get('id') ?? '';
const toolId     = SLUG_TO_ID[urlSegment] ?? SLUG_TO_ID[queryId] ?? '';
let tool;

function leave() {
  window.location.replace('/');
}

// ── Page ─────────────────────────────────────────────────────────────────────
function render() {
  document.title = tool.seoTitle;

  // ── Render navbar ────────────────────────────────────────────────────────────
  document.getElementById('navLogo').innerHTML =
    `<img class="logo-icon" src="${SITE.logoIcon}" alt="Ronin Citadel Logo">`;
  document.getElementById('navTitle').textContent = SITE.navTitle;

  const navActionsEl = document.getElementById('navActions');
  SITE.navLinks.forEach(link => {
    const a = document.createElement('a');
    a.href = link.href;
    a.className = `btn btn-${link.style}`;
    a.textContent = link.label;
    navActionsEl.appendChild(a);
  });

  // ── Render hero ──────────────────────────────────────────────────────────────
  const heroEl = document.getElementById('toolHero');
  heroEl.classList.add('tool-hero--' + tool.id);

  // If tool has a real photo, set it as background-image (overlays the CSS gradient)
  if (tool.img) heroEl.style.backgroundImage = `url('${tool.img}')`;

  // CTA button(s)
  let ctaHtml;
  if (tool.type === 'feature' && tool.badge) {
    // A planned portal feature: nothing to open or download yet.
    ctaHtml = `<span class="tool-badge">${tool.badge}</span>`;
  } else if (tool.type === 'feature') {
    ctaHtml = `<a href="/login" class="btn btn-primary btn-lg">Open Ronin Citadel Portal →</a>`;
  } else if (tool.badge) {
    ctaHtml = `
      <span class="tool-badge">${tool.badge}</span>
      <button class="btn btn-ghost btn-lg" disabled style="opacity:0.4;cursor:not-allowed;">Download not yet available</button>
    `;
  } else {
    ctaHtml = `
      <a href="${tool.download}" class="btn btn-primary btn-lg">
        ⬇ Download ${tool.name}${tool.size ? `<span class="btn-meta" data-release="size">${tool.size}</span>` : ''}
      </a>
      ${tool.github ? `<a href="${tool.github}" class="btn btn-ghost btn-lg">View on GitHub</a>` : ''}
    `;
  }

  document.getElementById('toolHeroInner').innerHTML = `
    <a href="/" class="tool-back">← Back to Ronin Citadel</a>
    ${tool.iconImg
      ? `<img class="tool-hero-logo" src="/${tool.iconImg}" alt="${tool.name} logo" width="72" height="72">`
      : `<div class="tool-hero-icon">${tool.icon}</div>`}
    <div class="tool-eyebrow">${tool.eyebrow}</div>
    <h1 class="tool-name">${tool.name}</h1>
    <p class="tool-tagline">${tool.tagline}</p>
    ${tool.download ? `<p class="tool-version">Version <span data-release="version">${tool.version}</span></p>` : ''}
    <div class="tool-cta">${ctaHtml}</div>
  `;

  // ── Render body ──────────────────────────────────────────────────────────────
  const bodyEl = document.getElementById('toolBody');

  // The newest release, so the version and download link are never out of date.
  // The values in tool-page-config.js show until this answers, or if it cannot.
  function showRelease() {
    if (!tool.download) return;
    const app = tool.id === 'private' ? 'vitals' : tool.id;
    RCApps.track(app, 'view');
    document.querySelectorAll(`a[href="${tool.download}"]`).forEach(a => {
      a.dataset.app = app;
      a.dataset.event = 'download';
    });
    RCApps.releases().then(all => {
      const release = all[app];
      if (!release) return;
      const size = release.sizeBytes ? `~${Math.round(release.sizeBytes / 1048576)} MB` : tool.size;
      document.querySelectorAll('[data-event="download"]').forEach(a => { a.href = release.downloadUrl; });
      document.querySelectorAll('[data-release="version"]').forEach(el => { el.textContent = release.version; });
      document.querySelectorAll('[data-release="size"]').forEach(el => { el.textContent = size; });
    });
  }

  function zoomable(src, img) {
    return `<a href="${src}" target="_blank" rel="noopener" title="Open full size">${img}</a>`;
  }

  // Build screenshots HTML
  function buildScreenshots(shots) {
    if (!shots || shots.length === 0) return '';

    // One to a row, and each opens at full size: the app's own text is small.
    return `<div class="tool-screenshots"><div class="tool-section-label">Screenshots</div>${shots.map(s => `
      <div class="screenshot-block">
        ${zoomable(s.src, `<img src="${s.src}" alt="${s.caption || ''}" loading="lazy">`)}
        ${s.caption ? `<div class="screenshot-caption">${s.caption}</div>` : ''}
      </div>`).join('')}</div>`;
  }

  // Build feature tiles HTML
  function buildFeatureTile(f) {
    if (f.img) {
      // If the screenshot is missing, drop the <img> so the tile degrades to a
      // clean text tile instead of showing a broken-image icon.
      return `
        <div class="feature-tile feature-tile--has-img">
          ${zoomable(f.img, `<img class="tile-screenshot" src="${f.img}" alt="${f.title}" loading="lazy" onerror="this.parentElement.remove()">`)}
          <div class="tile-text">
            <div class="feature-tile-icon">${f.icon}</div>
            <h3 class="feature-tile-title">${f.title}</h3>
            <p class="feature-tile-desc">${f.desc}</p>
          </div>
        </div>`;
    }
    return `
      <div class="feature-tile">
        <div class="feature-tile-icon">${f.icon}</div>
        <h3 class="feature-tile-title">${f.title}</h3>
        <p class="feature-tile-desc">${f.desc}</p>
      </div>`;
  }

  // One row for each group of features: its picture on one side, the list on the
  // other, swapping sides down the page as on the home page.
  function buildRow(r, i) {
    return `
      <section class="tool-row${i % 2 ? ' tool-row--flip' : ''}">
        <div class="tool-row-in">
          <figure class="tool-shot">
            ${zoomable(`/${r.img}`, `<img src="/${r.img}" alt="${r.caption}" loading="lazy">`)}
            <figcaption class="screenshot-caption">${r.caption}</figcaption>
          </figure>
          <div>
            <div class="tool-row-kick">${r.kick}</div>
            <h2 class="tool-row-title">${r.title}</h2>
            <ul class="tool-row-list">${r.items.map(f => `<li><strong>${f.title}</strong><span>${f.desc}</span></li>`).join('')}</ul>
          </div>
        </div>
      </section>`;
  }

  // Build the download / info panel at the bottom
  function buildInfoPanel(t) {
    if (t.type === 'feature' && !t.badge) {
      return `
        <div class="tool-info-panel tool-info-panel--feature">
          <div class="info-panel-label">Portal Feature</div>
          <p class="info-panel-desc">
            ${t.name} is built into the Ronin Citadel web portal.
            No separate download needed. Open the portal and navigate to it.
          </p>
          <a href="/login" class="btn btn-primary btn-lg">Open Ronin Citadel Portal →</a>
          <a href="/" class="btn btn-ghost" style="margin-top:4px">← Back to Home</a>
        </div>`;
    }

    if (t.badge) {
      return `
        <div class="tool-info-panel tool-info-panel--dev">
          <div class="info-panel-label">${t.type === 'feature' ? 'Planned' : 'In Development'}</div>
          <p class="info-panel-desc">
            ${t.type === 'feature' ? `${t.name} is not in the portal yet.` : `${t.name} is currently being built. Check back for release announcements.`}
          </p>
          <a href="/" class="btn btn-ghost">← Back to Home</a>
        </div>`;
    }

    return `
      <div class="tool-info-panel">
        <div class="info-panel-label">Download</div>
        <div class="tool-info-meta">
          <div class="meta-item"><span class="meta-label">Version</span><span class="meta-value" data-release="version">${t.version}</span></div>
          <div class="meta-item"><span class="meta-label">Platform</span><span class="meta-value">${t.platform}</span></div>
          <div class="meta-item"><span class="meta-label">Requires</span><span class="meta-value">${t.requires}</span></div>
          <div class="meta-item"><span class="meta-label">Size</span><span class="meta-value" data-release="size">${t.size}</span></div>
        </div>
        <a href="${t.download}" class="btn btn-primary btn-lg">⬇ Download ${t.name}</a>
        ${t.github ? `<a href="${t.github}" class="btn btn-ghost" style="margin-top:8px">View Source on GitHub</a>` : ''}
      </div>`;
  }

  const intro = `<p class="tool-desc">${tool.desc}</p>`;
  bodyEl.innerHTML = tool.rows
    ? `
    <div class="tool-container tool-container--intro">${intro}</div>
    ${tool.rows.map(buildRow).join('')}
    <div class="tool-container">${buildInfoPanel(tool)}</div>
  `
    : `
    <div class="tool-container">
      ${intro}

      <div class="tool-section-label">Features</div>
      <div class="tool-features-grid">
        ${tool.features.map(buildFeatureTile).join('')}
      </div>

      ${buildScreenshots(tool.screenshots)}

      ${buildInfoPanel(tool)}
    </div>
  `;

  showRelease();
}

if (!toolId) {
  leave();
} else {
  // If the file cannot be read, the text the server sent stays on screen.
  fetch('/data/tools.json')
    .then(res => (res.ok ? res.json() : null))
    .then(all => {
      if (!all) return;
      tool = all[toolId];
      if (tool) render(); else leave();
    });
}
