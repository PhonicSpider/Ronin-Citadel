// The dashboard: a sidebar (machines, then what the chosen machine has) and one page
// beside it. Addresses:
//   /{org}                                   the sign-in default machine
//   /{org}/machines/{mach}                   Overview
//   /{org}/machines/{mach}/servers           every server's console
//   /{org}/machines/{mach}/servers/{id}      one game server
//   /{org}/machines/{mach}/firewall
//   /{org}/machines/{mach}/system
// The agent connects to /{org}/machines/{mach} over WSS; a plain GET there is this page.
//
// Items are dimmed, never hidden, when the role is too low. The backend enforces the
// same rule, and tests/contract.test.mjs checks this table against the real routes.

(function () {
  'use strict';

  const GATES = [
    { id: 'add-machine', minRole: 'owner' },
    { id: 'setup',       minRole: 'owner' },
    { id: 'console',     minRole: 'admin' },
    { id: 'firewall',    minRole: 'admin' },
    { id: 'servers',     minRole: 'community_admin' },
    { id: 'overview',    minRole: 'community_admin' },
    { id: 'system',      minRole: 'community_admin' },
    { id: 'restart-rsm', minRole: 'admin' },
    { id: 'backup',      minRole: 'admin' },
    { id: 'history',     minRole: 'admin' },
  ];
  const ROLES = ['viewer', 'community_admin', 'admin', 'owner'];
  const ROLE_NAMES = { viewer: 'viewer', community_admin: 'moderator', admin: 'admin', owner: 'owner' };

  // The API allows 300 requests per 15 minutes, so an open page has to be sparing:
  // these come to about 200, and nothing is asked while the tab is hidden.
  const SERVERS_MS = 20_000;      // the machine list and the server list
  const OVERVIEW_MS = 10_000;
  const HISTORY_MS = 60_000;
  const NET_SAMPLES = 60;
  const CONFIRM_MS = 3000;
  const OLD_AGENT_RETRY_MS = 60_000;   // a Server Manager without the overview yet

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const STATUS = { online: 'Online', starting: 'Starting', offline: 'Offline', unreachable: "Can't reach" };

  const dash = () => window.RC_dashboard;
  const toast = (message, type) => window.RC_showToast?.(message, type);
  const byId = (id) => document.getElementById(id);

  let role = 'viewer';
  let route = { page: 'overview', serverId: null };
  let servers = null;          // null until the first answer
  let serversError = null;
  let overview = null;
  let overviewError = null;
  let retryAfter = 0;
  let system = null;
  let history_ = null;         // recent actions; null until the first answer
  let allWarnings = false;
  const net = [];              // recent { rx, tx } samples for the graph
  let armed = null;            // the button waiting for its second click
  let armedTimer = null;
  let generation = 0;          // replies for an earlier machine are dropped
  const open = { servers: true, system: false };

  const can = (id) => ROLES.indexOf(role) >= ROLES.indexOf(GATES.find(g => g.id === id).minRole);
  const needs = (id) => toast(`That needs the ${ROLE_NAMES[GATES.find(g => g.id === id).minRole]} role or higher.`, 'error');

  // ── Small DOM helpers ─────────────────────────────────────────────────────
  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children.filter(c => c !== null && c !== undefined && c !== false));
    return node;
  }

  function svg(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    return node;
  }

  function button(className, label, run, key) {
    const node = el('button', className, label);
    node.type = 'button';
    if (key) node.dataset.key = key;
    node.addEventListener('click', run);
    return node;
  }

  // A button that acts on its second click, and keeps waiting across a redraw.
  function confirmButton(className, label, key, run) {
    return button(className, armed === key ? 'Confirm?' : label, () => {
      clearTimeout(armedTimer);
      if (armed === key) { armed = null; run(); return; }
      armed = key;
      armedTimer = setTimeout(() => { armed = null; draw(); }, CONFIRM_MS);
      draw();
    }, key);
  }

  const card = (title, ...children) => el('div', 'card', el('div', 'card-title', title), ...children);
  const note = (text, isError) => el('div', isError ? 'card card-note card-error' : 'card card-note', text);
  const dot = (state) => el('span', `dot dot-${STATUS[state] ? state : 'offline'}`);
  const stateOf = (server) => {
    const state = String(server.status || '').toLowerCase();
    return STATUS[state] ? state : 'offline';
  };

  function since(iso) {
    const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
    if (Number.isNaN(minutes)) return '';
    if (minutes < 1) return 'just now';
    const [n, unit] = minutes < 60 ? [minutes, 'minute']
      : minutes < 1440 ? [Math.round(minutes / 60), 'hour']
      : [Math.round(minutes / 1440), 'day'];
    return `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  }
  const ago = (iso) => `backed up ${since(iso)}`.trim();

  function uptime(seconds) {
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} m`;
    const hours = Math.floor(minutes / 60);
    return hours < 48 ? `${hours} h ${minutes % 60} m` : `${Math.floor(hours / 24)} days`;
  }

  function size(bytes) {
    if (bytes >= 1e12) return `${(bytes / 1e12).toFixed(1)} TB`;
    if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(bytes >= 1e10 ? 0 : 1)} GB`;
    return `${Math.round((bytes || 0) / 1e6)} MB`;
  }

  function speed(bytes) {
    if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB/s`;
    if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} KB/s`;
    return `${Math.round(bytes || 0)} B/s`;
  }

  const machine = () => dash().machine();
  const machineRow = () => dash().machines().find(m => m.id === machine()?.id) ?? null;
  const isOnline = () => String(machineRow()?.status || '').toLowerCase() === 'online';

  // ── Talking to the portal ─────────────────────────────────────────────────
  async function getJson(path, options) {
    const res  = await RC.apiFetch(path, options);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
    return json;
  }

  const relay = async (body) => (await getJson(`/api/agent/${encodeURIComponent(machine().id)}/command`,
    { method: 'POST', body: JSON.stringify(body) })).data;

  async function loadServers() {
    if (!machine() || !can('servers')) return;
    const gen = generation;
    try {
      const data = await getJson(`/api/servers?machineId=${encodeURIComponent(machine().id)}`);
      if (gen !== generation) return;
      servers = data.servers ?? [];
      serversError = null;
    } catch (err) {
      if (gen !== generation) return;
      serversError = err.message || 'Could not load the servers.';
    }
    draw();
  }

  // Only the pages that show live figures ask the machine for them.
  async function loadOverview() {
    if (!machine() || !isOnline() || !can('overview') || !['overview', 'server'].includes(route.page)) return;
    if (Date.now() < retryAfter) return;
    const gen = generation;
    try {
      const data = await relay({ action: 'system', system: { op: 'overview' } });
      if (gen !== generation) return;
      overview = data;
      overviewError = null;
      if (data?.net) {
        net.push({ rx: Number(data.net.rxSec) || 0, tx: Number(data.net.txSec) || 0 });
        if (net.length > NET_SAMPLES) net.shift();
      }
    } catch (err) {
      if (gen !== generation) return;
      overview = null;
      overviewError = err.message || 'Could not read the machine.';
      if (/Unknown system op/i.test(overviewError)) retryAfter = Date.now() + OLD_AGENT_RETRY_MS;
    }
    draw();
  }

  async function loadHistory() {
    if (!machine() || !can('history') || route.page !== 'overview') return;
    const gen = generation;
    try {
      const data = await getJson(`/api/machines/${encodeURIComponent(machine().id)}/activity`);
      if (gen !== generation) return;
      history_ = data.activity ?? [];
    } catch {
      if (gen !== generation) return;
      history_ = history_ ?? [];
    }
    draw();
  }

  async function loadSystem() {
    if (!machine() || !can('system')) return;
    const gen = generation;
    try {
      const data = await relay({ action: 'system', system: { op: 'status' } });
      if (gen !== generation) return;
      system = data;
    } catch (err) {
      if (gen !== generation) return;
      system = { error: err.message };
    }
    draw();
  }

  async function act(body, done) {
    try {
      await relay(body);
      toast(done, 'success');
      const gen = generation;
      // The answer is only an acknowledgement; the new state arrives a moment later.
      [1500, 5000].forEach(ms => setTimeout(() => { if (gen === generation) { loadServers(); loadOverview(); } }, ms));
      setTimeout(() => { if (gen === generation) loadHistory(); }, 1500);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  // ── Server buttons ────────────────────────────────────────────────────────
  function serverButtons(server) {
    const controls = window.RC_serverControls(server, role);
    const send = (action, done) => act({ action, gameServer: server.rsm_id }, `${done} to ${server.name}.`);
    return el('div', 'btn-row',
      controls.includes('start') && button('btn btn-start', '▶ Start', () => send('start', 'Start sent'), `start-${server.id}`),
      controls.includes('restart') && confirmButton('btn btn-ghost', '↻ Restart', `restart-${server.id}`, () => send('restart', 'Restart sent')),
      controls.includes('stop') && confirmButton('btn btn-primary', '■ Stop', `stop-${server.id}`, () => send('stop', 'Stop sent')),
    );
  }

  function backupButton(server) {
    if (!server.rsm_id) return null;
    return button(can('backup') ? 'btn btn-ghost' : 'btn btn-ghost is-locked', 'Back up', () => {
      if (!can('backup')) return needs('backup');
      act({ action: 'backup', gameServer: server.rsm_id }, `Backup of ${server.name} started.`);
    }, `backup-${server.id}`);
  }

  // ── Overview ──────────────────────────────────────────────────────────────
  function gauge(title, percent, className, detail) {
    const value = Math.max(0, Math.min(100, Math.round(percent) || 0));
    const picture = svg('svg', { viewBox: '0 0 200 110', class: `gauge ${className}`, role: 'img', 'aria-label': `${title} ${value}%` });
    const arc = { d: 'M20 100 A80 80 0 0 1 180 100', pathLength: '100' };
    picture.append(svg('path', { ...arc, class: 'gauge-track' }));
    if (value > 0) picture.append(svg('path', { ...arc, class: 'gauge-fill', 'stroke-dasharray': `${value} 100` }));
    const text = svg('text', { x: '100', y: '96', 'text-anchor': 'middle', class: 'gauge-text' });
    text.textContent = `${value}%`;
    picture.append(text);
    return card(title, picture, detail ? el('div', 'dim center', detail) : null);
  }

  function networkCard() {
    const top = Math.max(1, ...net.map(s => Math.max(s.rx, s.tx)));
    const line = (field, className) => svg('polyline', {
      class: className,
      // Newest at the right-hand edge.
      points: net.map((s, i) => `${400 - ((net.length - 1 - i) * 400) / (NET_SAMPLES - 1)},${66 - (s[field] / top) * 60}`).join(' '),
    });
    const graph = svg('svg', { viewBox: '0 0 400 70', preserveAspectRatio: 'none', class: 'net-graph', 'aria-hidden': 'true' });
    graph.append(line('rx', 'net-rx'), line('tx', 'net-tx'));
    const last = net.at(-1) ?? { rx: 0, tx: 0 };
    return card('System network', graph, el('div', 'dim',
      el('span', 'key-rx', '● '), `Download ${speed(last.rx)}   `, el('span', 'key-tx', '● '), `Upload ${speed(last.tx)}`));
  }

  // ── Overview: what each card says ─────────────────────────────────────────
  // The overview is for looking. Starting, stopping, consoles, firewall and setup
  // live behind the sidebar; a tile leads to its server's page.
  const statsById = () => new Map((overview?.servers ?? []).map(s => [s.id, s]));

  function serverTile(server, found) {
    const state = stateOf(server);
    const up = state === 'online' && Number.isFinite(found?.upSeconds) ? ` ${uptime(found.upSeconds)}` : '';
    const running = state === 'online' && found;
    const figure = (value, label) => el('div', '', el('b', '', value), el('small', '', label));
    const [backup, tone] = !found ? ['', '']
      : found.backupFailed ? ['Last backup failed', 'is-warn']
      : found.lastBackup ? [`Backed up ${since(found.lastBackup)}`, '']
      : ['Never backed up', 'is-warn'];
    const tile = button('card tile', '', () => go({ page: 'server', serverId: server.id }), `tile-${server.id}`);
    tile.append(
      el('span', 'tile-name', dot(state), server.name),
      el('span', 'dim', `${server.game || 'unknown game'} · ${STATUS[state]}${up}`),
      el('span', 'tile-figures',
        figure(running && found.players !== null && found.players !== undefined ? String(found.players) : '–', 'players'),
        figure(running ? `${Math.round(found.cpu) || 0}%` : '–', 'CPU'),
        figure(running ? `${((found.ramMB || 0) / 1024).toFixed(1)} GB` : '–', 'RAM')),
      el('span', 'tile-foot', el('span', tone, backup), el('span', 'tile-open', 'Open ›')),
    );
    return tile;
  }

  function serverTiles() {
    if (serversError) return note(serversError, true);
    if (!servers) return note('Loading servers…');
    const stats = statsById();
    return el('div', 'ov-tiles',
      ...servers.map(server => serverTile(server, stats.get(server.rsm_id))),
      el('div', 'card tile-add', 'Add servers in Ronin Server Manager'));
  }

  function warningBar(warnings) {
    if (!warnings.length) return null;
    const rest = warnings.length - 1;
    return el('div', 'card card-warn warn-bar',
      el('div', 'grow', ...(allWarnings ? warnings : warnings.slice(0, 1)).map(w => el('div', 'warn-line', w))),
      rest ? button('btn btn-ghost', allWarnings ? 'Show less' : `${rest} more`, () => { allWarnings = !allWarnings; draw(); }, 'warn-more') : null);
  }

  function drivesCard(drives) {
    if (!drives?.length) return null;
    return card('Drives', ...drives.map(drive => {
      const used = drive.totalBytes ? Math.min(100, Math.max(0, 100 - (drive.freeBytes / drive.totalBytes) * 100)) : 0;
      const fill = el('i', used >= 90 ? 'is-low' : '');
      fill.style.width = `${used}%`;
      return el('div', 'drive',
        el('div', 'drive-name', el('span', '', [drive.name, drive.label].filter(Boolean).join(' ')), el('span', 'dim', `${size(drive.freeBytes)} free`)),
        el('div', 'drive-bar', fill));
    }));
  }

  const fact = (name, value, tone) => el('div', 'fact', el('span', '', name), el('span', tone || 'dim', value));

  // One request per server, in turn, so a refusal names the server it was about.
  async function backupAll(list) {
    if (!can('backup')) return needs('backup');
    const gen = generation;
    let started = 0;
    for (const server of list) {
      if (gen !== generation) return;
      try { await relay({ action: 'backup', gameServer: server.rsm_id }); started++; }
      catch (err) { toast(`${server.name}: ${err.message}`, 'error'); }
    }
    if (started) toast(`Backup started for ${started} server${started === 1 ? '' : 's'}.`, 'success');
    loadHistory();
  }

  function backupsCard() {
    const known = (servers ?? []).filter(s => s.rsm_id);
    if (!known.length) return null;
    const stats = statsById();
    const names = (list) => list.map(s => s.name).join(', ');
    const last = known.map(s => [s, stats.get(s.rsm_id)?.lastBackup]).filter(([, at]) => at)
      .sort((a, b) => new Date(b[1]) - new Date(a[1]))[0];
    const never = known.filter(s => stats.has(s.rsm_id) && !stats.get(s.rsm_id).lastBackup);
    const failed = known.filter(s => stats.get(s.rsm_id)?.backupFailed);
    const facts = [fact('Last backup', last ? `${last[0].name}, ${since(last[1])}` : 'None yet')];
    const plan = overview.backups;   // older Server Managers do not send this
    if (plan) {
      const next = plan.next && known.find(s => s.rsm_id === plan.next.id);
      facts.push(fact('Next scheduled', next
        ? `${next.name}, ${new Date(plan.next.at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`
        : 'Nothing scheduled'));
    }
    facts.push(fact('Never backed up', never.length ? names(never) : 'None', never.length ? 'is-warn' : ''));
    facts.push(fact('Failed recently', failed.length ? names(failed) : 'None', failed.length ? 'is-warn' : ''));
    if (plan) facts.push(fact('Space used by backups', `${size(plan.totalBytes)}${plan.drive ? ` on ${plan.drive}` : ''}`));
    const all = button(can('backup') ? 'btn btn-ghost' : 'btn btn-ghost is-locked', 'Back up all', () => backupAll(known), 'backup-all');
    return el('div', 'card ov-list ov-backups', el('div', 'card-title title-row', 'Backups', all), ...facts);
  }

  const DID = {
    'server.start': 'started', 'server.stop': 'stopped', 'server.restart': 'restarted',
    'server.command': 'sent a command to', 'server.backup': 'started a backup of',
    'firewall.add': 'added a firewall rule', 'firewall.remove': 'removed a firewall rule', 'firewall.toggle': 'changed a firewall rule',
    'system.restart': 'restarted Server Manager', 'machine.registered': 'added this machine',
    'machine.token_created': 'made a new agent token', 'machine.token_revoked': 'revoked an agent token',
  };

  function historyCard() {
    if (!can('history')) return null;
    const rows = !history_ ? [el('div', 'dim', 'Loading…')]
      : !history_.length ? [el('div', 'dim', 'Nothing has been changed from the portal yet.')]
      : history_.map(entry => {
        const what = DID[entry.action] ?? entry.action.replace(/[._]/g, ' ');
        const target = entry.action.startsWith('server.') ? ` ${entry.serverName ? `"${entry.serverName}"` : 'a server'}` : '';
        return el('div', 'fact', el('span', '', el('b', '', entry.username ?? 'Someone'), ` ${what}${target}`), el('span', 'dim', since(entry.created_at)));
      });
    return el('div', 'card ov-list ov-history', el('div', 'card-title', 'Recent actions'), ...rows);
  }

  function overviewPage() {
    if (!can('overview')) return [note('You are a viewer of this organization. Machine details are for moderators and above.')];
    if (!isOnline()) return [note('This machine is not connected. Open Ronin Server Manager on it.'), serverTiles()];
    if (!overview) {
      const old = /Unknown system op/i.test(overviewError ?? '');
      return [
        note(old ? 'Update Ronin Server Manager on this machine to see hardware, network, backups and activity here.'
          : overviewError ?? 'Reading the machine…', Boolean(overviewError) && !old),
        serverTiles(),
      ];
    }
    const ram = overview.ram ?? {};
    const log = el('pre', 'log-box', (overview.activity ?? []).join('\n') || 'Nothing logged yet.');
    log.dataset.key = 'activity';
    const drives = drivesCard(overview.drives);
    return [el('div', 'overview', ...[
      warningBar(overview.warnings ?? []),
      el('div', drives ? 'ov-top' : 'ov-top no-drives', ...[
        el('div', 'grid-2',
          gauge('CPU', overview.cpu, 'gauge-cpu'),
          gauge('RAM', ram.totalMB ? (ram.usedMB / ram.totalMB) * 100 : 0, 'gauge-ram',
            ram.totalMB ? `${(ram.usedMB / 1024).toFixed(1)} of ${(ram.totalMB / 1024).toFixed(0)} GB` : '')),
        networkCard(),
        drives,
      ].filter(Boolean)),
      el('div', 'sb-label', 'Game servers'),
      serverTiles(),
      el('div', can('console') ? 'ov-bottom' : 'ov-bottom no-log', ...[
        backupsCard(),
        historyCard(),
        can('console') ? el('div', 'card ov-log', el('div', 'card-title', 'Server Manager activity'), log) : null,
      ].filter(Boolean)),
    ].filter(Boolean))];
  }

  // ── One game server ───────────────────────────────────────────────────────
  const currentServer = () => (servers ?? []).find(s => String(s.id) === String(route.serverId)) ?? null;

  function serverPage() {
    const server = currentServer();
    if (!server) return [note(serversError ?? (servers ? 'That server is not on this machine.' : 'Loading…'), Boolean(serversError))];
    const found = (overview?.servers ?? []).find(s => s.id === server.rsm_id);
    const detail = [server.game || 'unknown game'];
    if (found && stateOf(server) === 'online') {
      if (found.players !== null && found.players !== undefined) detail.push(`${found.players} players`);
      detail.push(`CPU ${Math.round(found.cpu) || 0}%`, `RAM ${((found.ramMB || 0) / 1024).toFixed(1)} GB`);
    }
    if (found) detail.push(found.lastBackup ? ago(found.lastBackup) : 'never backed up');
    const buttons = serverButtons(server);
    if (found) buttons.append(...[backupButton(server)].filter(Boolean));
    return [el('div', 'card server-head',
      el('div', 'grow', el('div', 'server-state', dot(stateOf(server)), STATUS[stateOf(server)]), el('div', 'dim', detail.join(' · '))),
      buttons,
    )];
  }

  // The command box lives outside the part that redraws, so typing is not lost.
  function commandForm(server) {
    const input = el('input', 'modal-input');
    input.type = 'text';
    input.maxLength = 2000;
    input.placeholder = 'Type a command…';
    input.setAttribute('aria-label', `Console command for ${server.name}`);
    const send = el('button', 'btn btn-ghost', 'Send');
    send.type = 'submit';
    const form = el('form', 'command-form', input, send);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const command = input.value.trim();
      if (!command || send.disabled) return;
      send.disabled = true;
      try {
        await relay({ action: 'command', gameServer: server.rsm_id, command });
        input.value = '';
      } catch (err) {
        toast(err.message, 'error');   // the text stays, to try again
      } finally {
        send.disabled = false;
      }
    });
    return form;
  }

  let footFor = null;
  function drawFoot() {
    const server = route.page === 'server' ? currentServer() : null;
    const wanted = server && window.RC_serverControls(server, role).includes('command') ? server.rsm_id : null;
    if (wanted === footFor) return;
    footFor = wanted;
    byId('viewFoot').replaceChildren(...(wanted ? [commandForm(server)] : []));
  }

  // ── System ────────────────────────────────────────────────────────────────
  function systemPage() {
    if (!can('system')) return [note('Machine details are for moderators and above.')];
    const facts = !system ? [el('div', 'dim', 'Asking Server Manager…')]
      : system.error ? [el('div', 'dim', system.error)]
      : [['Server Manager', system.version], ['Platform', system.platform], ['Servers online', `${system.online ?? 0} of ${system.servers ?? 0}`]]
        .map(([name, value]) => el('div', 'line', el('span', 'grow', name), el('span', 'dim', String(value ?? '?'))));
    const restart = can('restart-rsm')
      ? confirmButton('btn btn-primary', 'Restart Server Manager', 'restart-rsm', async () => {
        try { await dash().rsmRestart(); } catch (err) { toast(err.message, 'error'); }
      })
      : button('btn btn-ghost is-locked', 'Restart Server Manager', () => needs('restart-rsm'));
    return [card('Status', ...facts), card('Restart', el('p', 'dim', 'Restarts Ronin Server Manager on this machine. The portal reconnects on its own.'), restart)];
  }

  // ── Sidebar ───────────────────────────────────────────────────────────────
  function navButton(label, { active, gate, run, caret, lead, sub, key }) {
    const locked = gate && !can(gate);
    const node = button(['tree-item', sub && 'tree-sub', active && 'active', locked && 'is-locked'].filter(Boolean).join(' '), '', () => {
      if (locked) return needs(gate);
      run();
    }, key ?? `nav-${label}`);
    node.append(...(lead ?? []), el('span', 'tree-label', label));
    if (caret !== undefined) {
      node.append(el('span', 'tree-caret', caret ? '▾' : '▸'));
      node.setAttribute('aria-expanded', String(caret));
    }
    if (active) node.setAttribute('aria-current', 'page');
    return node;
  }

  function drawSidebar() {
    const machines = dash().machines();
    const items = [el('div', 'sb-label', 'Machines'), ...machines.map(m => navButton(m.name, {
      active: m.id === machine()?.id,
      lead: [dot(String(m.status || '').toLowerCase() === 'online' ? 'online' : 'offline')],
      run: () => selectMachine(m),
      key: `machine-${m.id}`,
    }))];
    items.push(navButton('+ Add machine', { gate: 'add-machine', run: () => window.RC_machineModals?.openAddMachine() }));

    if (machine()) {
      items.push(el('div', 'sb-label', 'This machine'));
      items.push(navButton('Overview', { active: route.page === 'overview', run: () => go({ page: 'overview' }) }));
      items.push(navButton('Servers', { gate: 'servers', caret: open.servers, run: () => { open.servers = !open.servers; draw(); } }));
      if (open.servers && can('servers')) {
        items.push(...(servers ?? []).map(server => navButton(server.name, {
          sub: true,
          active: route.page === 'server' && String(route.serverId) === String(server.id),
          lead: [dot(stateOf(server)), el('span', 'game-badge', String(server.game || '?').split(/[\s-]+/).map(w => w[0]).join('').slice(0, 2).toUpperCase())],
          run: () => go({ page: 'server', serverId: server.id }),
          key: `server-${server.id}`,
        })));
        items.push(navButton('All consoles', { sub: true, gate: 'console', active: route.page === 'consoles', run: () => go({ page: 'consoles' }) }));
      }
      items.push(navButton('Firewall', { gate: 'firewall', active: route.page === 'firewall', run: () => go({ page: 'firewall' }) }));
      items.push(navButton('System', { gate: 'system', active: route.page === 'system', run: () => go({ page: 'system' }) }));
      items.push(navButton('Setup', { gate: 'setup', run: () => window.RC_machineModals?.openTokens(machine()) }));
    }

    const orgs = dash().orgs();
    if (orgs.length > 1) {
      const select = el('select', 'modal-input org-select', ...orgs.map(o => new Option(o.name, o.slug)));
      select.value = dash().orgSlug();
      select.dataset.key = 'org';
      select.setAttribute('aria-label', 'Organization');
      select.addEventListener('change', () => changeOrg(select.value));
      items.unshift(el('div', 'sb-label', 'Organization'), select);
    }
    byId('tree').replaceChildren(...items);
  }

  // ── Drawing ───────────────────────────────────────────────────────────────
  const TITLES = { consoles: 'All consoles', firewall: 'Firewall', system: 'System' };

  function draw() {
    // A redraw replaces the buttons; put the keyboard back where it was.
    const focused = document.activeElement?.dataset?.key;
    const logBox = byId('view').querySelector('.log-box');
    const scrolled = ['.ov-backups', '.ov-history'].map(name => [name, byId('view').querySelector(name)?.scrollTop ?? 0]);
    const logAt = logBox && logBox.scrollHeight - logBox.scrollTop > logBox.clientHeight + 24 ? logBox.scrollTop : null;

    drawSidebar();
    let content = [];
    if (!machine()) {
      content = [note(dash().machines().length ? 'Pick a machine on the left.'
        : can('add-machine') ? 'No machines yet. Use “Add machine” on the left to connect your first one.'
        : 'This organization has no machines yet.')];
    } else if (route.page === 'overview') content = overviewPage();
    else if (route.page === 'server') content = serverPage();
    else if (route.page === 'system') content = systemPage();
    byId('view').replaceChildren(...content.filter(Boolean));
    drawFoot();

    const server = route.page === 'server' ? currentServer() : null;
    byId('pageTitle').textContent = !machine() ? 'Dashboard'
      : route.page === 'overview' ? `${machine().name} overview`
      : route.page === 'server' ? server?.name ?? 'Server'
      : TITLES[route.page];
    byId('pageCount').textContent = machine() && servers
      ? `${servers.filter(s => stateOf(s) === 'online').length} of ${servers.length} online` : '';

    const log = byId('view').querySelector('.log-box');
    if (log) log.scrollTop = logAt ?? log.scrollHeight;
    for (const [name, top] of scrolled) { const node = byId('view').querySelector(name); if (node) node.scrollTop = top; }
    if (focused) document.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }

  // The firewall list and the consoles are their own parts of the page: they are
  // opened once when the page is, not on every redraw.
  let shown = null;
  function showParts() {
    const server = route.page === 'server' ? currentServer() : null;
    const want = !machine() ? null
      : route.page === 'firewall' && can('firewall') ? 'firewall'
      : route.page === 'consoles' && can('console') ? 'consoles'
      : server?.rsm_id && can('console') ? `server:${server.rsm_id}`
      : null;
    if (want === shown) return;
    shown = want;
    dash().closeFirewall();
    window.RC_closeConsole?.();
    if (want === 'firewall') dash().openFirewall('list', false);
    else if (want === 'consoles') window.RC_openConsole(machine().id, 'All servers');
    else if (want) window.RC_openConsole(machine().id, server.name, server.rsm_id);
  }

  // ── Moving around ─────────────────────────────────────────────────────────
  function pathFor(next) {
    const base = ['', dash().orgSlug() || 'dashboard'];
    if (machine()) {
      base.push('machines', machine().slug);
      if (next.page === 'server') base.push('servers', next.serverId);
      else if (next.page === 'consoles') base.push('servers');
      else if (next.page !== 'overview') base.push(next.page);
    }
    return base.map((part, i) => (i ? encodeURIComponent(part) : part)).join('/');
  }

  function readPath() {
    const [section, slug, page, id] = window.location.pathname.split('/').filter(Boolean).slice(1).map(decodeURIComponent);
    const machines = dash().machines();
    const wanted = section === 'machines' && slug ? machines.find(m => m.slug === slug) : null;
    const found = wanted
      ?? machines.find(m => m.slug === dash().defaultMachineSlug())
      ?? machines.find(m => String(m.status || '').toLowerCase() === 'online')
      ?? machines[0] ?? null;
    const next = { page: 'overview', serverId: null };
    if (wanted && page === 'servers') Object.assign(next, id ? { page: 'server', serverId: id } : { page: 'consoles' });
    else if (wanted && (page === 'firewall' || page === 'system')) next.page = page;
    return { found, next };
  }

  function forgetMachine() {
    generation++;
    servers = null; serversError = null;
    overview = null; overviewError = null;
    retryAfter = 0;
    system = null;
    history_ = null;
    allWarnings = false;
    net.length = 0;
    armed = null;
    shown = null;
    footFor = null;
    byId('viewFoot').replaceChildren();
    dash().closeFirewall();
    window.RC_closeConsole?.();
  }

  async function show(next) {
    route = { serverId: null, ...next };
    armed = null;
    if (route.page === 'system') open.system = true;
    // On a phone the menu closes itself; the shell's button keeps its state right.
    if (document.querySelector('.dash-sidebar').classList.contains('open')) document.querySelector('.sb-toggle').click();
    draw();
    showParts();
    if (route.page === 'system') loadSystem();
    if (servers === null) await loadServers();
    showParts();            // a server page needs the list before it can open its console
    loadOverview();
    loadHistory();
  }

  function go(next) {
    Router.push(pathFor(next));
    show(next);
  }

  function selectMachine(m) {
    if (machine()?.id !== m.id) { forgetMachine(); dash().setMachine(m); }
    go({ page: 'overview' });
  }

  async function changeOrg(slug) {
    try {
      forgetMachine();
      await dash().switchOrg(slug);
    } catch (err) {
      toast(err.message || 'Could not switch organization.', 'error');
    }
    restore(false);
  }

  // Settles the screen on the address: first load, Back and Forward, or after the
  // machine list changed under us.
  function restore(fromAddress = true) {
    const { found, next } = readPath();
    const target = fromAddress ? found : (dash().machines().find(m => m.id === machine()?.id) ?? found);
    if (target?.id !== machine()?.id) { forgetMachine(); dash().setMachine(target); }
    else if (target) dash().setMachine(target);
    Router.replace(pathFor(next));
    show(next);
  }

  async function onPopState() {
    const slug = window.location.pathname.split('/')[1];
    if (slug !== dash().orgSlug() && dash().orgs().some(o => o.slug === slug)) {
      forgetMachine();
      await dash().switchOrg(slug).catch(err => toast(err.message, 'error'));
    }
    restore();
  }

  // The machine list carries each machine's online state, so it is re-read too.
  async function tick() {
    if (document.hidden) return;
    await dash().reloadMachines();
    await loadServers();
    showParts();
  }

  // ── Background web ────────────────────────────────────────────────────────
  function drawWeb() {
    const web = byId('webSvg');
    const spokes = 16, radius = 500, rings = 10;
    const at = (i, r) => [r * Math.cos((2 * Math.PI * i) / spokes), r * Math.sin((2 * Math.PI * i) / spokes)];
    for (let i = 0; i < spokes; i++) {
      const [x, y] = at(i, radius);
      web.append(svg('line', { x1: 0, y1: 0, x2: x, y2: y }));
    }
    for (let ring = 1; ring <= rings; ring++) {
      const r = (radius * ring) / rings;
      let d = `M${at(0, r).join(' ')}`;
      for (let i = 1; i <= spokes; i++) {
        const [x, y] = at(i, r), [px, py] = at(i - 1, r);
        d += ` Q${((x + px) / 2) * 0.9} ${((y + py) / 2) * 0.9} ${x} ${y}`;
      }
      web.append(svg('path', { d }));
    }
  }

  // ── Entry points ──────────────────────────────────────────────────────────
  function init(userRole) {
    role = userRole || 'viewer';
    drawWeb();
    restore();
    window.addEventListener('popstate', onPopState);
    setInterval(tick, SERVERS_MS);
    setInterval(() => { if (!document.hidden) loadOverview(); }, OVERVIEW_MS);
    setInterval(() => { if (!document.hidden) loadHistory(); }, HISTORY_MS);
  }

  window.RC_view = {
    init,
    setRole: (next) => { role = next || 'viewer'; },
    // After a machine was added or deleted.
    refresh: () => restore(false),
    open: (m) => selectMachine(m),
  };
}());
