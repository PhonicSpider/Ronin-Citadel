// An organization's Vitals seats, on the Organization page, for those who manage
// billing. Names go in as text only.
(function () {
  'use strict';

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    node.append(...children);
    return node;
  }

  async function mount(card, orgId) {
    if (!card) return;
    const path = `/api/orgs/${encodeURIComponent(orgId)}/vitals/seats`;
    const alert = el('div', { className: 'alert alert-error', role: 'alert', style: 'display:none; margin:8px 0;' });

    async function call(url, method, json) {
      const res = await RC.apiFetch(url, { method: method || 'GET', body: json ? JSON.stringify(json) : undefined }).catch(() => null);
      const data = res ? await res.json().catch(() => ({})) : {};
      if (res && res.ok) return data;
      alert.textContent = data.error || data.errors?.[0]?.message || 'That did not work. Try again in a moment.';
      alert.style.display = 'flex';
      return null;
    }

    async function draw() {
      const state = await call(path);
      // Nothing is shown to organizations without Vitals.
      if (!state?.show) { card.hidden = true; return; }
      const act = (member) => el('button', {
        type: 'button', className: 'btn btn-ghost btn-sm', textContent: member.hasSeat ? 'Take seat back' : 'Give a seat',
        disabled: !member.hasSeat && state.given >= state.total,
        onclick: async () => {
          alert.style.display = 'none';
          const done = member.hasSeat
            ? await call(`${path}/${member.userId}`, 'DELETE')
            : await call(path, 'POST', { userId: member.userId });
          if (done) draw();
        },
      });
      const rows = state.members.map((member) => el('div', { className: 'member-row' },
        el('span', { className: 'member-username', textContent: member.username }),
        el('span', { className: 'row-note', textContent: member.hasSeat
          ? `Seat · ${member.pcs} of ${state.maxPcs} PCs · ${member.lastSeenAt ? 'last checked in ' + new Date(member.lastSeenAt).toLocaleDateString() : 'not checked in yet'}`
          : 'No seat' }),
        act(member)));
      card.replaceChildren(
        el('span', { className: 'sb-label', textContent: 'Ronin Vitals seats' }),
        el('p', {}, `${state.given} of ${state.total} seats given out. `,
          state.shop ? el('a', { href: '/pricing', textContent: 'Buy more in the shop', style: 'color:var(--cyan)' }) : ''),
        alert,
        el('div', { className: 'member-list' }, ...rows),
        el('p', { className: 'row-note', textContent: 'A seat taken back stops at that PC’s next check-in, or at its licence date if it is offline.' }));
      card.hidden = false;
    }
    await draw();
  }

  window.RC_vitalsSeats = { mount };
})();
