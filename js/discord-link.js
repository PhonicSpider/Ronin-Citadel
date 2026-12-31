// Linking your own Discord account, on the account page. The card stays hidden for
// people whose organizations have no connection to link to.
(function () {
  'use strict';

  const POLL_MS = 8_000;
  const card = document.getElementById('discordCard');
  const body = document.getElementById('discordBody');
  if (!card) return;

  let state = { connections: [], links: [], pending: [], needsTotp: false };
  let codes = {};   // integrationId -> { code, expires }
  let timer = null;

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    node.append(...children.filter((c) => c !== null && c !== undefined));
    return node;
  }
  const para = (text) => el('p', { className: 'section-sub', textContent: text });
  const button = (text, onclick, cls) => el('button', { type: 'button', className: 'btn ' + (cls || 'btn-ghost'), textContent: text, onclick });
  const row = (title, ...children) => el('div', { className: 'session-row', style: 'flex-direction:column; align-items:flex-start;' },
    el('div', { className: 'session-device', textContent: title }), ...children);

  function problem(text) {
    const box = document.getElementById('discordAlert');
    box.className = 'alert alert-error';
    box.textContent = text;
    box.style.display = text ? 'flex' : 'none';
  }

  async function call(path, method, json) {
    const res = await RC.apiFetch('/api/discord-links' + path, { method: method || 'GET', body: json ? JSON.stringify(json) : undefined })
      .catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (res && res.ok) return data;
    problem(data.errors?.[0]?.message || data.error || 'That did not work. Try again in a moment.');
    return null;
  }

  async function refresh() {
    const got = await call('');
    if (!got) return;
    state = got;
    draw();
  }

  function draw() {
    const rows = [];
    for (const p of state.pending) {
      const id = 'discordTotp-' + p.integrationId;
      const totp = state.needsTotp ? el('input', { className: 'field-input', id, inputMode: 'numeric', maxLength: 6, autocomplete: 'one-time-code', style: 'max-width:160px' }) : null;
      rows.push(row(`Confirm it is you: ${p.name} (${p.orgName})`,
        para(`Link Discord user ${p.discordName} to your Citadel account?`),
        totp ? el('label', { className: 'field-label', htmlFor: id, textContent: 'Two-step code' }) : null, totp,
        el('div', {}, button('Yes, that is me', async () => {
          problem('');
          const done = await call('/confirm', 'POST', { integrationId: p.integrationId, ...(totp ? { totp: totp.value } : {}) });
          if (done) { delete codes[p.integrationId]; refresh(); }
        }, 'btn-primary'), ' ', button('No, refuse', async () => {
          if (await call('/' + p.integrationId, 'DELETE')) { delete codes[p.integrationId]; refresh(); }
        }))));
    }
    for (const c of state.connections) {
      if (state.pending.some((p) => p.integrationId === c.integrationId)) continue;
      const have = codes[c.integrationId];
      const live = have && have.expires > Date.now();
      rows.push(row(`${c.name} (${c.orgName})`,
        para(`Linking lets the bot in ${c.name} tell Citadel which Discord user typed a command. Citadel keeps only a scrambled form of your Discord ID.`),
        live ? el('div', { style: 'font:700 28px Consolas,monospace; letter-spacing:.14em;', textContent: have.code }) : null,
        live ? para('Works once, for 10 minutes. In Discord run /citadel link and paste it.') : null,
        button(live ? 'Get another code' : 'Get a code', async () => {
          problem('');
          const made = await call('/code', 'POST', { integrationId: c.integrationId });
          if (!made) return;
          codes[c.integrationId] = { code: made.code, expires: new Date(made.expiresAt).getTime() };
          draw();
          watch();
        })));
    }
    for (const l of state.links) {
      rows.push(row(`${l.name} (${l.orgName})`,
        para(`Your Discord account is linked (since ${new Date(l.linkedAt).toLocaleDateString()}).`),
        button('Unlink', async () => { if (await call('/' + l.integrationId, 'DELETE')) refresh(); })));
    }
    card.hidden = !rows.length;
    body.replaceChildren(...rows);
  }

  // While a code is out, look for the bot's request. Stops when the codes lapse.
  function watch() {
    if (timer) return;
    timer = setInterval(async () => {
      const waiting = Object.values(codes).some((c) => c.expires > Date.now());
      if (!waiting) { clearInterval(timer); timer = null; draw(); return; }
      if (document.hidden) return;
      const got = await call('');
      // Redraw only on a change, so typing a two-step code is not interrupted.
      if (got && JSON.stringify(got) !== JSON.stringify(state)) { state = got; draw(); }
    }, POLL_MS);
  }

  // Called by the page once signed in.
  window.loadDiscordLinks = refresh;
})();
