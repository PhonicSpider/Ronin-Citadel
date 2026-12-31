// Your own Vitals licence, on the account page: signed-in PCs and the offline
// licence file. Hidden for anyone without a seat or a PC.
(function () {
  'use strict';

  const card = document.getElementById('vitalsCard');
  if (!card) return;

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
    return node;
  }
  const para = (text) => el('p', { className: 'section-sub', textContent: text });
  const button = (text, onclick) => el('button', { type: 'button', className: 'btn btn-ghost', textContent: text, onclick });
  const day = (iso) => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  const WHY = {
    no_seat: 'You have no seat now.', seat_removed: 'Your seat was taken back.', unpaid: 'The subscription is unpaid.',
    cancelled: 'The subscription has ended.', left_organization: 'You left the organization.', account_locked: 'Your account is locked.',
  };
  let alert = null;

  async function call(path, method, json) {
    const res = await RC.apiFetch('/api/vitals' + path, { method: method || 'GET', body: json ? JSON.stringify(json) : undefined })
      .catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (res && res.ok) return data;
    if (alert) {
      alert.textContent = data.error || data.errors?.[0]?.message || 'That did not work. Try again in a moment.';
      alert.style.display = 'flex';
    }
    return null;
  }

  // Asks in place before a file is removed, and says what removing cannot do.
  function confirmRemove(row, file, left) {
    const box = el('div', { className: 'alert alert-error', style: 'display:block; margin:0 0 10px;' },
      el('div', { textContent: `Remove file ${file.id.slice(0, 8)} only if you are not using it. Its place frees up now, and Vitals stops using the file the next time it can reach Citadel. A PC that never goes online keeps working until ${day(file.validUntil)}.` }),
      el('div', { textContent: `Removals left in these 30 days: ${left}.`, style: 'margin:6px 0 10px;' }),
      button('Yes, remove it', async () => { if (await call('/devices/' + file.id, 'DELETE')) refresh(); }), ' ',
      button('Keep it', () => box.remove()));
    row.parentNode.querySelectorAll('[data-confirm]').forEach((old) => old.remove());
    box.dataset.confirm = '';
    row.after(box);
  }

  function draw(state) {
    alert = el('div', { className: 'alert alert-error', role: 'alert', style: 'display:none; margin:0 0 14px;' });
    const rows = state.devices.map((d) => {
      const file = d.kind === 'file';
      const name = file ? `Offline licence file · File ID ${d.id.slice(0, 8)}` : d.pcName || 'Name not shared';
      const about = file ? `Downloaded ${day(d.createdAt)}. Never checks in; works until ${day(d.validUntil)}.`
        : `Last checked in ${d.lastSeenAt ? day(d.lastSeenAt) : 'never'}.`;
      return el('div', { className: 'session-row' },
        el('div', {}, el('div', { className: 'session-device', textContent: name }), el('div', { className: 'section-sub', textContent: about })),
        !file && button('Sign out', async () => { if (await call('/devices/' + d.id, 'DELETE')) refresh(); }),
        file && state.removalsLeft > 0 && button('Remove', (event) => confirmRemove(event.target.closest('.session-row'), d, state.removalsLeft)));
    });

    let download = null;
    if (!state.licence.reason && state.twoStep) {
      const totp = el('input', { className: 'field-input', id: 'vitalsTotp', inputMode: 'numeric', maxLength: 6, autocomplete: 'one-time-code', style: 'max-width:160px' });
      download = el('div', { style: 'margin-top:14px;' },
        el('label', { className: 'field-label', style: 'display:block; margin-bottom:6px;', htmlFor: 'vitalsTotp', textContent: 'Two-step code, to download a licence file' }), totp,
        el('div', { style: 'margin-top:8px;' }, button('Download offline licence file', async () => {
          const made = await call('/offline-licence', 'POST', { totp: totp.value });
          if (!made) return;
          const url = URL.createObjectURL(new Blob([made.licence], { type: 'application/json' }));
          el('a', { href: url, download: 'ronin-vitals.licence' }).click();
          URL.revokeObjectURL(url);
          refresh();
        })),
        para(`For a PC with no internet. It uses one of your ${state.max}.`));
    }

    card.replaceChildren(
      el('div', { className: 'section-title', textContent: 'Ronin Vitals' }),
      para(state.licence.reason ? (WHY[state.licence.reason] ?? 'No licence.') : `Licence from ${state.licence.organizationName}.`),
      para(`Signed in on ${state.devices.length} of ${state.max} PCs. A sixth sign-in drops the oldest PC; a licence file keeps its place until it expires, unless you remove it as unused. A signed-out PC stops at its next check-in; an offline PC or a downloaded file keeps working until its licence date.`),
      alert, ...rows,
      !state.licence.reason && !state.twoStep ? para('Turn on two-step sign-in (below) to sign in a PC or download a licence file.') : '',
      download ?? '');
  }

  async function refresh() {
    const state = await call('/me');
    if (!state) return;
    card.hidden = !(state.enabled && state.show);
    if (!card.hidden) draw(state);
  }

  // Called by the page once signed in.
  window.loadVitalsLicence = refresh;
})();
