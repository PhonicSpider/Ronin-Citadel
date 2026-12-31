// Discord alerts: the organization owner's connections for a bot. Names come from
// the database, so everything is put on the page as text, never as markup.
(function () {
  'use strict';

  const SENDS = 'The bot you connect receives the names of the servers you switch on, your PC’s name and what happened. ' +
    'What it posts is then stored by Discord. No addresses, player names, console text or passwords are sent.';
  const QUIET_AFTER_MS = 5 * 60_000;
  const POLL_MS = 8_000;

  let org = null;
  let data = { connections: [], servers: [] };
  let timers = [];

  const $ = (id) => document.getElementById(id);

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    node.append(...children.filter((c) => c !== null && c !== undefined));
    return node;
  }
  const card = (cls, ...children) => el('div', { className: 'section-card ' + (cls || '') }, ...children);
  const heading = (text) => el('div', { className: 'section-title', textContent: text });
  const para = (text, cls) => el('p', { className: cls || '', textContent: text });
  function button(text, onclick, cls) {
    return el('button', { type: 'button', className: 'btn ' + (cls || 'btn-ghost'), textContent: text, onclick });
  }
  const actions = (...buttons) => el('div', { className: 'dc-actions' }, ...buttons);
  function table(heads, rows) {
    return el('div', { className: 'dc-scroll' }, el('table', { className: 'dc-table' },
      el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', { scope: 'col', textContent: h })))),
      el('tbody', {}, ...rows.map((cells) => el('tr', {}, ...cells.map((c) => el('td', {}, c)))))));
  }

  function show(title, sub, ...content) {
    timers.forEach(clearInterval);
    timers = [];
    $('pageAlert').style.display = 'none';
    $('pageTitle').textContent = title;
    $('pageSub').textContent = sub;
    $('view').replaceChildren(...content);
  }

  function alertMessage(text) {
    const box = $('pageAlert');
    box.className = 'alert alert-error';
    box.textContent = text;
    box.style.display = 'flex';
  }

  // One request; a refusal is shown in the server's own words.
  async function call(path, method, body) {
    const res = await RC.apiFetch(path, { method: method || 'GET', body: body ? JSON.stringify(body) : undefined })
      .catch(() => null);
    const json = res ? await res.json().catch(() => ({})) : {};
    if (res && res.ok) return json;
    alertMessage(json.errors?.[0]?.message || json.error || 'That did not work. Try again in a moment.');
    return null;
  }

  const base = () => `/api/orgs/${org.id}/integrations`;

  async function load() {
    const got = await call(base());
    if (got) data = got;
    return got;
  }

  function ago(when) {
    if (!when) return 'Never';
    const s = Math.max(0, Math.round((Date.now() - new Date(when)) / 1000));
    if (s < 90) return `${s} seconds ago`;
    if (s < 5400) return `${Math.round(s / 60)} minutes ago`;
    if (s < 129600) return `${Math.round(s / 3600)} hours ago`;
    return `${Math.round(s / 86400)} days ago`;
  }

  function state(c) {
    if (!c.connected) return el('span', { className: 'dc-state', textContent: 'Waiting for the bot' });
    const quiet = !c.lastUsedAt || Date.now() - new Date(c.lastUsedAt) > QUIET_AFTER_MS;
    return el('span', { className: 'dc-state ' + (quiet ? 'quiet' : 'ok'), textContent: quiet ? 'Bot has stopped checking' : 'Working' });
  }

  const oldPcs = () => [...new Set(data.servers.filter((s) => s.supported === false).map((s) => s.machineName))];

  // ── The list ───────────────────────────────────────────────────────────────
  async function list() {
    if (!await load()) return;
    if (!data.connections.length) {
      show('Discord alerts', 'Hear in Discord when a server crashes, starts, stops or has an update.',
        card('dc-narrow', heading('No Discord server is connected'),
          para('You need a bot that works with Citadel in your Discord server. ArkenBot is the first one planned.'),
          actions(button('New connection', create, 'btn-primary')),
          para('Only the organization owner can do this.', 'dc-note')));
      return;
    }
    const rows = data.connections.map((c) => [c.name, String(c.servers.filter((s) => s.alerts).length),
      ago(c.lastUsedAt), state(c), button('Manage', () => manage(c.id), 'btn-ghost btn-sm')]);
    const old = oldPcs();
    show('Discord alerts', 'One connection for each Discord server.',
      actions(button('New connection', create, 'btn-primary')),
      card('', table(['Connection', 'Servers with alerts', 'Bot last checked', 'State', ''], rows)),
      old.length ? el('div', { className: 'alert alert-warn', style: 'display:flex',
        textContent: `${old.join(', ')} cannot send alerts yet. It needs a newer Server Manager.` }) : null);
  }

  // ── Choosing servers ───────────────────────────────────────────────────────
  function picker(chosen) {
    const boxes = [];
    const rows = data.servers.map((s) => {
      const have = chosen.find((c) => c.serverId === s.id) || {};
      const old = s.supported === false && !have.alerts;
      const alerts = el('input', { type: 'checkbox', checked: !!have.alerts, disabled: old });
      const commands = el('input', { type: 'checkbox', checked: !!have.commands, disabled: old });
      // Commands need alerts on, so the result of one is seen.
      commands.onchange = () => { if (commands.checked) alerts.checked = true; };
      alerts.onchange = () => { if (!alerts.checked) commands.checked = false; };
      boxes.push({ serverId: s.id, alerts, commands });
      const alertCell = el('div', {},
        old ? el('div', { className: 'dc-note', textContent: 'Alerts need a newer Server Manager on this PC' }) : null,
        el('label', { className: 'dc-switch' }, alerts, ' Send alerts'));
      return [s.name, s.game || '', s.machineName, alertCell,
        el('label', { className: 'dc-switch' }, commands, ' Allow start, stop, restart')];
    });
    const node = data.servers.length
      ? table(['Server', 'Game', 'PC', 'Alerts', 'Commands'], rows)
      : para('There are no game servers in this organization yet.', 'dc-note');
    return {
      node,
      value: () => boxes.map((b) => ({ serverId: b.serverId, alerts: b.alerts.checked, commands: b.commands.checked }))
        .filter((s) => s.alerts || s.commands),
    };
  }

  // ── New connection ─────────────────────────────────────────────────────────
  function create() {
    const name = el('input', { className: 'field-input', id: 'connName', maxLength: 64 });
    const servers = picker([]);
    const go = button('Create and get a code', async () => {
      go.disabled = true;
      const made = await call(base(), 'POST', { name: name.value, servers: servers.value() });
      if (made) codeScreen(made.integration.id, made); else go.disabled = false;
    }, 'btn-primary');
    show('New connection', 'Step 1 of 2: name it and choose what it may tell Discord.',
      card('dc-narrow', el('label', { className: 'field-label', htmlFor: 'connName', textContent: 'Name (only you see this)' }), name),
      card('', servers.node, para('Both are off until you switch them on. Allowing commands also switches that server’s alerts on, so the result is seen.', 'dc-note')),
      card('dc-narrow', heading('This connection can'),
        para('Read server names, their state and their alerts.'),
        para('Start, stop or restart only the servers you allow, and only for a linked person whose Citadel role allows it. It cannot change settings or files.'),
        para(SENDS, 'dc-note'), actions(go, button('Cancel', list))));
    name.focus();
  }

  function codeScreen(connectionId, made) {
    const expires = new Date(made.expiresAt).getTime();
    const left = el('p', { className: 'dc-note' });
    const waiting = para('Waiting for the bot…');
    waiting.setAttribute('role', 'status');
    const copy = button('Copy code', async () => {
      await navigator.clipboard.writeText(made.code).then(() => { copy.textContent = 'Copied'; },
        () => { copy.textContent = 'Select the code and copy it'; });
    });
    const again = button('Make a new code', async () => {
      const next = await call(`${base()}/${connectionId}/code`, 'POST');
      if (next) codeScreen(connectionId, next);
    });
    const step = (...parts) => el('li', {}, ...parts);
    show('Connect the bot', 'Step 2 of 2. The code works once, for 10 minutes.',
      card('dc-narrow', el('div', { className: 'dc-code', textContent: made.code }), el('div', {}, copy), left,
        el('ol', { className: 'dc-steps' },
          step('Add the bot to your Discord server.'),
          step('In Discord, run ', el('strong', { textContent: '/citadel connect' }), ' and paste the code.'),
          step('In Discord, pick the channel for alerts.')),
        para('The long-lived key goes straight from Citadel to the bot. It is never shown here or typed into Discord.', 'dc-note'),
        waiting, actions(button('Done', list, 'btn-primary'), again)));

    let done = false;
    const tick = () => {
      const seconds = Math.max(0, Math.round((expires - Date.now()) / 1000));
      left.textContent = seconds ? `Expires in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
        : 'This code has expired.';
      if (!seconds && !done) waiting.textContent = 'Make a new code to try again.';
    };
    tick();
    timers.push(setInterval(tick, 1000));
    // The bot using the code is the only thing that clears it.
    const before = data.connections.find((c) => c.id === connectionId)?.lastUsedAt ?? null;
    timers.push(setInterval(async () => {
      if (done || document.hidden || Date.now() > expires) return;
      if (!await load()) return;
      const now = data.connections.find((c) => c.id === connectionId);
      if (now && now.connected && now.lastUsedAt !== before) {
        done = true;
        waiting.textContent = 'The bot is connected.';
      }
    }, POLL_MS));
  }

  // ── Manage one connection ──────────────────────────────────────────────────
  async function manage(connectionId) {
    if (!await load()) return;
    const c = data.connections.find((x) => x.id === connectionId);
    if (!c) return list();
    const servers = picker(c.servers);
    const save = button('Save', async () => {
      save.disabled = true;
      if (await call(`${base()}/${c.id}`, 'PATCH', { servers: servers.value() })) list();
      else save.disabled = false;
    }, 'btn-primary');
    // Two presses, so one slip does not disconnect a community's alerts.
    let sure = false;
    const remove = button(`Disconnect ${c.name}`, async () => {
      if (!sure) { sure = true; remove.textContent = 'Press again to disconnect'; return; }
      remove.disabled = true;
      if (await call(`${base()}/${c.id}`, 'DELETE')) list(); else remove.disabled = false;
    }, 'btn-primary');
    const code = button('Connect the bot again', async () => {
      const next = await call(`${base()}/${c.id}/code`, 'POST');
      if (next) codeScreen(c.id, next);
    });
    const made = new Date(c.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    show(c.name, `Created ${made}${c.createdBy ? ` by ${c.createdBy}` : ''}. Bot last checked: ${ago(c.lastUsedAt)}.`,
      actions(button('Back to all connections', list)),
      card('', servers.node, actions(save, code)),
      card('dc-narrow', heading('Also sent for a PC with an alert on'), para('PC offline for 2 minutes, PC back, and Server Manager updates.')),
      card('dc-narrow', heading('Disconnect'),
        para('The bot’s key stops working at once and this connection’s stored alerts are deleted. Messages already in Discord stay there.'),
        actions(remove)));
  }

  initShell('orgs', async function (_user, orgSlug) {
    if (orgSlug) {
      $('navDashboard').href = '/' + orgSlug;
      $('navOrgs').href = '/' + orgSlug + '/orgs';
      $('navMachines').href = '/' + orgSlug + '/machines';
      $('navSettings').href = '/' + orgSlug + '/settings';
    }
    const got = await call('/api/orgs');
    if (!got) return;
    const here = location.pathname.split('/')[1];
    org = got.orgs.find((o) => o.slug === here);
    if (!org) { show('Discord alerts', '', para('Organization not found.')); return; }
    $('crumbOrg').textContent = org.name;
    if (!org.permissions.includes('integrations.manage')) {
      show('Discord alerts', '', card('dc-narrow', para('Only the organization owner can connect Discord.')));
      return;
    }
    await list();
  });
})();
