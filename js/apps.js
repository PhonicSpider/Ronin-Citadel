/* apps.js — latest releases of the desktop apps, and anonymous page counting.
   Depends on js/api.js (RC). Used by the home page and the app pages.          */
const RCApps = (() => {
  let request = null;

  // { vitals: { version, publishedAt, sizeBytes, downloadUrl }, ... }; {} if unknown.
  function releases() {
    request ??= RC.apiFetch('/api/apps/releases')
      .then(res => (res.ok ? res.json() : { releases: {} }))
      .then(body => body.releases ?? {})
      .catch(() => ({}));
    return request;
  }

  // One anonymous tally: which app, and what happened. Nothing about the visitor.
  // Browsers that ask not to be tracked are not counted.
  function track(app, event) {
    if (navigator.globalPrivacyControl) return;
    RC.apiFetch('/api/apps/events', { method: 'POST', body: JSON.stringify({ app, event }), keepalive: true });
  }

  // Elements marked data-app + data-event are counted when clicked.
  document.addEventListener('click', e => {
    const hit = e.target.closest('[data-app][data-event]');
    if (hit) track(hit.dataset.app, hit.dataset.event);
  });

  return { releases, track };
})();
