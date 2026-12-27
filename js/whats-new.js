// "What's new" in the portal sidebar. data/updates.json lists the updates, newest
// first. The light pulses while there is one you have not opened: green for a new
// feature, blue for a change to how things look or feel.

(function () {
  'use strict';

  const SEEN_KEY = 'rc_updates_seen';   // ids already opened, on this browser only
  const nav = document.querySelector('.side-nav');
  if (!nav) return;

  function readSeen() {
    try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY)) ?? []); }
    catch { return new Set(); }   // unreadable or blocked storage: show them as new
  }

  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  }

  const light = el('span', 'wn-light');
  light.setAttribute('aria-hidden', 'true');
  const button = el('button', 'side-nav-item wn-button', light, "What's new");
  button.type = 'button';

  const list = el('ul', 'wn-list');
  const close = el('button', 'btn btn-ghost', 'Close');
  close.type = 'button';
  const dialog = el('dialog', 'wn-dialog', el('h2', '', "What's new"), list, close);
  dialog.setAttribute('aria-label', "What's new");

  let updates = [];
  function paint() {
    const unseen = updates.filter(u => !readSeen().has(u.id));
    // Green wins when both kinds are waiting; once read, the light rests.
    const kind = (unseen.length ? unseen : updates).some(u => u.type === 'feature') ? 'feature' : 'design';
    light.className = `wn-light wn-${kind}${unseen.length ? ' wn-pulse' : ' wn-read'}`;
    button.setAttribute('aria-label', unseen.length ? `What's new, ${unseen.length} unread` : "What's new");
  }

  button.addEventListener('click', () => {
    const seen = readSeen();
    list.replaceChildren(...updates.map(u => el('li', seen.has(u.id) ? '' : 'is-new',
      el('span', `wn-light wn-${u.type === 'feature' ? 'feature' : 'design'}`),
      el('div', '',
        el('b', '', u.title),
        el('p', '', u.text),
        el('small', '', `${u.type === 'feature' ? 'New feature' : 'Design change'} · ${new Date(`${u.date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`)))));
    dialog.showModal();
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(updates.map(u => u.id))); }
    catch { /* storage blocked: the light keeps pulsing, nothing else depends on it */ }
    paint();
  });
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

  fetch('/data/updates.json', { cache: 'no-cache' })
    .then(res => (res.ok ? res.json() : Promise.reject(new Error(`updates.json: ${res.status}`))))
    .then(data => {
      updates = data.updates ?? [];
      if (!updates.length) return;
      nav.append(button);
      document.body.append(dialog);
      paint();
    })
    .catch(err => console.warn('[RC] What\'s new is unavailable:', err.message));
}());
