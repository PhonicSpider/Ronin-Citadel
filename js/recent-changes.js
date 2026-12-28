// recent-changes.js — the home page's "What's new" section, from the same
// data/updates.json as the portal's sidebar (newest first).

(function () {
  'use strict';

  const SHOWN = 4;
  const split = (updates) => ({ latest: updates.slice(0, SHOWN), earlier: updates.slice(SHOWN) });
  window.RC_recent = { split };

  const section = document.getElementById('updates');
  if (!section) return;

  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  }

  function item(update) {
    const kind = update.type === 'feature' ? 'New feature' : 'Design change';
    const when = new Date(`${update.date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    return el('li', `change change-${update.type === 'feature' ? 'feature' : 'design'}`,
      el('small', '', `${kind} · ${when}`),
      el('h3', '', update.title),
      el('p', '', update.text));
  }

  fetch('/data/updates.json', { cache: 'no-cache' })
    .then(res => (res.ok ? res.json() : Promise.reject(new Error(`updates.json: ${res.status}`))))
    .then(data => {
      const { latest, earlier } = split(data.updates ?? []);
      if (!latest.length) return;
      document.getElementById('changesLatest').replaceChildren(...latest.map(item));
      document.getElementById('changesEarlier').replaceChildren(...earlier.map(item));
      document.getElementById('changesMore').hidden = !earlier.length;
      section.hidden = false;
      document.getElementById('updatesLink').hidden = false;
    })
    // The section stays hidden: the rest of the page does not depend on it.
    .catch(err => console.warn('[RC] Recent changes are unavailable:', err.message));
}());
