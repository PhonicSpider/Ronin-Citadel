// The dashboard: a sidebar (machines, then what the chosen machine has) and one page
// beside it. Addresses:
//   /{org}                                   the sign-in default machine
//   /{org}/machines                          every machine: open, set up, remove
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

  // What each item needs, by the backend's permission names. The backend enforces
  // it; this only dims what would be refused.
  const GATES = [
    { id: 'add-machine', permission: 'machines.manage' },
    { id: 'setup', permission: 'machines.manage' },
    { id: 'remove-machine', permission: 'machines.manage' },
    { id: 'add-server', permission: 'servers.install' },
    { id: 'remove-server', permission: 'servers.install' },
    { id: 'upkeep', permission: 'backups.manage' },
    { id: 'restore', permission: 'backups.restore' },
    { id: 'console', permission: 'console.view' },
    { id: 'firewall', permission: 'firewall.manage' },
    { id: 'servers', permission: 'servers.view' },
    { id: 'overview', permission: 'servers.view' },
    { id: 'system', permission: 'servers.view' },
    { id: 'health', permission: 'machines.health' },
    { id: 'restart-rsm', permission: 'server_manager.restart' },
    { id: 'backup', permission: 'backups.manage' },
    { id: 'history', permission: 'activity.view' },
    { id: 'quick-actions', permission: 'console.command' },
    { id: 'players', permission: 'servers.view' },
    { id: 'player-actions', permission: 'players.act' },
    { id: 'force-kill', permission: 'servers.force_kill' },
    { id: 'auto-restart', permission: 'servers.auto_restart' },
    { id: 'files', permission: 'files.view' },
  ];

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
  let loading = null;          // { id, action, asking }: a stop refused because it is still loading
  let generation = 0;          // replies for an earlier machine are dropped
  const open = { servers: true, system: false };

  // Pages about the PC itself, hidden from someone given only some of its servers.
  const PC_ONLY = ['add-machine', 'setup', 'remove-machine', 'add-server', 'remove-server', 'firewall', 'system', 'health', 'restart-rsm'];

  const permitted = (permission) => dash().permissions().includes(permission);
  const can = (id) => permitted(GATES.find(g => g.id === id).permission) && !(machineRow()?.partial && PC_ONLY.includes(id));
  const needs = () => toast('Your role does not allow this. The organization owner can change that.', 'error');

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
    if (!res.ok) throw Object.assign(new Error(json.error || `Request failed (${res.status})`), { code: json.code });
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

  // Asked when the overview is opened, not on a timer (js/pc-health.js).
  async function loadHealth(again = false) {
    if (!machine() || !isOnline() || !can('health') || route.page !== 'overview') return;
    const id = machine().id;
    const gen = generation;
    if (!again && window.RC_health.current(id)) return;
    const work = window.RC_health.load(id, () => getJson(`/api/agent/${encodeURIComponent(id)}/health`), again);
    if (again) draw();    // shows "Checking…"
    await work;
    if (gen === generation) draw();
  }

  const healthCard = () => (can('health') && machine()
    ? window.RC_health.card(machine().id, { el, button }, () => loadHealth(true)) : null);

  async function loadHistory() {
    if (!machine() || machineRow()?.partial || !can('history') || !['overview', 'server'].includes(route.page)) return;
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

  async function act(body, done, refused) {
    try {
      await relay(body);
      toast(done, 'success');
      const gen = generation;
      // The answer is only an acknowledgement; the new state arrives a moment later.
      [1500, 5000].forEach(ms => setTimeout(() => { if (gen === generation) { loadServers(); loadOverview(); } }, ms));
      setTimeout(() => { if (gen === generation) loadHistory(); }, 1500);
    } catch (err) {
      if (!refused?.(err)) toast(err.message, 'error');
    }
  }

  // ── Server buttons ────────────────────────────────────────────────────────
  function serverButtons(server) {
    const controls = window.RC_serverControls(server, dash().permissions());
    const send = (action, done) => {
      loading = null;
      act({ action, gameServer: server.rsm_id }, `${done} to ${server.name}.`, (err) => {
        if (err.code !== 'server_loading') return false;
        loading = { id: server.id, action };
        draw();
        return true;
      });
    };
    return el('div', 'btn-row',
      controls.includes('start') && button('btn btn-start', '▶ Start', () => send('start', 'Start sent'), `start-${server.id}`),
      controls.includes('restart') && restartButton(server, () => send('restart', 'Restart sent')),
      controls.includes('stop') && confirmButton('btn btn-primary', '■ Stop', `stop-${server.id}`, () => send('stop', 'Stop sent')),
    );
  }

  // A PC that can count down asks when; an older one restarts after a second press.
  function restartButton(server, now) {
    if (!window.RC_countdown.supported(server)) return confirmButton('btn btn-ghost', '↻ Restart', `restart-${server.id}`, now);
    return button('btn btn-ghost', '↻ Restart', () => window.RC_countdown.ask(
      { machineId: machine().id, server, what: 'restart', now }), `restart-${server.id}`);
  }

  // Server Manager will not stop a server that is still loading. Going ahead
  // anyway takes two presses.
  function loadingNotice(server) {
    if (loading?.id !== server.id) return null;
    if (stateOf(server) === 'offline') { loading = null; return null; }
    const restart = loading.action === 'restart';
    const anyway = restart ? 'Restart anyway' : 'Stop anyway';
    if (!loading.asking) {
      return el('div', 'loading-notice', el('p', '', `${server.name} is still loading and cannot save yet. It has not been ${restart ? 'restarted' : 'stopped'}.`),
        el('div', 'btn-row', button('btn btn-ghost', anyway, () => { loading.asking = true; draw(); }, `anyway-${server.id}`)));
    }
    const go = () => {
      const { action } = loading;
      loading = null;
      act({ action, gameServer: server.rsm_id, force: true }, `${restart ? 'Restart' : 'Stop'} sent to ${server.name}.`);
      draw();
    };
    return el('div', 'loading-notice',
      el('p', 'loading-title', `${restart ? 'Restart' : 'Stop'} ${server.name} without waiting?`),
      el('p', '', 'It is still loading, so it may not save. Anything since the last save could be lost, and anyone playing is disconnected.'),
      el('div', 'btn-row',
        button('btn btn-primary', anyway, go, `anyway-go-${server.id}`),
        button('btn btn-ghost', 'Wait', () => { loading = null; draw(); }, `anyway-wait-${server.id}`)));
  }

  function backupButton(server) {
    if (!server.rsm_id) return null;
    return button(can('backup') ? 'btn btn-ghost' : 'btn btn-ghost is-locked', 'Back up', () => {
      if (!can('backup')) return needs('backup');
      act({ action: 'backup', gameServer: server.rsm_id }, `Backup of ${server.name} started.`);
    }, `backup-${server.id}`);
  }

  // ── Overview ──────────────────────────────────────────────────────────────
  function gaugePicture(title, percent, className, reading) {
    const value = Math.max(0, Math.min(100, Math.round(percent) || 0));
    const picture = svg('svg', { viewBox: '0 0 200 110', class: `gauge ${className}`, role: 'img', 'aria-label': `${title} ${value}%` });
    const arc = { d: 'M20 100 A80 80 0 0 1 180 100', pathLength: '100' };
    picture.append(svg('path', { ...arc, class: 'gauge-track' }));
    if (value > 0) picture.append(svg('path', { ...arc, class: 'gauge-fill', 'stroke-dasharray': `${value} 100` }));
    const text = svg('text', { x: '100', y: '96', 'text-anchor': 'middle', class: 'gauge-text' });
    text.textContent = reading ?? `${value}%`;
    picture.append(text);
    return picture;
  }

  function gauge(title, percent, className, detail) {
    return card(title, gaugePicture(title, percent, className), detail ? el('div', 'dim center', detail) : null);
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
    const figure = (value, label) => el('div', 'figure', el('b', '', value), el('small', '', label));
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
      button(can('add-server') ? 'card tile-add' : 'card tile-add is-locked', '+ Add a server', addServer, 'add-server-tile'));
  }

  function addServer() {
    if (!can('add-server')) return needs('add-server');
    window.RC_addServer.open(machine());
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
    'server.kill': 'force killed', 'server.autorestart': 'changed auto-restart for',
    'server.player_action': 'used a player action on',
    'files.downloaded': 'downloaded a file from this server',
    'files.uploaded': 'uploaded a file to this server',
    'files.folder_made': 'made a folder on this server',
    'files.renamed': 'renamed a file on this server',
    'files.deleted': 'deleted a file on this server',
    'firewall.add': 'added a firewall rule', 'firewall.remove': 'removed a firewall rule', 'firewall.toggle': 'changed a firewall rule',
    'system.restart': 'restarted Server Manager', 'config.saved': 'saved a settings file',
    'server.install_started': 'started installing', 'server.uninstalled': 'removed', 'server.uninstall_failed': 'could not remove',
    'schedule.saved': 'changed the schedule', 'server.update': 'started an update of', 'countdown.started': 'started a countdown on', 'countdown.delayed': 'delayed the countdown on', 'countdown.cancelled': 'cancelled the countdown on',
    'server.restore': 'restored a backup of', 'server.restore_failed': 'could not restore a backup of', 'machine.registered': 'added this machine',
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

  // What a connected machine's overview is made of, one entry per panel.
  function overviewParts() {
    const ram = overview.ram ?? {};
    const log = can('console') ? el('pre', 'log-box', (overview.activity ?? []).join('\n') || 'Nothing logged yet.') : null;
    if (log) log.dataset.key = 'activity';
    return {
      warnings: warningBar(overview.warnings ?? []),
      cpu: gauge('CPU', overview.cpu, 'gauge-cpu'),
      ram: gauge('RAM', ram.totalMB ? (ram.usedMB / ram.totalMB) * 100 : 0, 'gauge-ram',
        ram.totalMB ? `${(ram.usedMB / 1024).toFixed(1)} of ${(ram.totalMB / 1024).toFixed(0)} GB` : ''),
      network: networkCard(),
      drives: drivesCard(overview.drives),
      servers: serverTiles(),
      backups: backupsCard(),
      history: historyCard(),
      health: healthCard(),
      log: log && el('div', 'card ov-log', el('div', 'card-title', 'Server Manager activity'), log),
    };
  }

  function overviewPage() {
    if (!can('overview')) return [note('Your role in this organization does not include machine details.')];
    if (!isOnline()) return [note('This machine is not connected. Open Ronin Server Manager on it.'), serverTiles()];
    // Someone with only some of the servers gets those, not the PC's figures.
    if (machineRow()?.partial) return [serverTiles()];
    if (!overview) {
      const old = /Unknown system op/i.test(overviewError ?? '');
      return [
        note(old ? 'Update Ronin Server Manager on this machine to see hardware, network, backups and activity here.'
          : overviewError ?? 'Reading the machine…', Boolean(overviewError) && !old),
        serverTiles(),
      ];
    }
    const part = overviewParts();
    return [el('div', 'overview', ...[
      part.warnings,
      el('div', part.drives ? 'ov-top' : 'ov-top no-drives', ...[el('div', 'grid-2', part.cpu, part.ram), part.network, part.drives].filter(Boolean)),
      el('div', 'sb-label', 'Game servers'),
      part.servers,
      el('div', part.log ? 'ov-bottom' : 'ov-bottom no-log', ...[part.backups, part.history, part.log].filter(Boolean)),
      part.health,
    ].filter(Boolean))];
  }

  // ── One game server ───────────────────────────────────────────────────────
  const currentServer = () => (servers ?? []).find(s => String(s.id) === String(route.serverId)) ?? null;

  // Server Manager's own page for a game server, in the portal: live figures, its
  // controls and the game's quick actions. Older Server Managers send neither
  // autoRestart nor quickActions, and then those are left out.
  const DESTRUCTIVE = /destroy|wipe|delete|kill/i;

  function serverPage() {
    const server = currentServer();
    if (!server) return [note(serversError ?? (servers ? 'That server is not on this machine.' : 'Loading…'), Boolean(serversError))];
    return Object.values(serverParts(server)).filter(Boolean);
  }

  function serverParts(server) {
    const found = (overview?.servers ?? []).find(s => s.id === server.rsm_id);
    const state = stateOf(server);

    const buttons = serverButtons(server);
    if (typeof found?.autoRestart === 'boolean' && (state === 'online' || state === 'starting')) {
      buttons.append(confirmButton(can('force-kill') ? 'btn btn-ghost is-warn' : 'btn btn-ghost is-locked', 'Force kill', `kill-${server.id}`,
        () => can('force-kill') ? act({ action: 'kill', gameServer: server.rsm_id }, `${server.name} was force killed.`) : needs('force-kill')));
    }
    if (found) buttons.append(...[backupButton(server)].filter(Boolean));

    return {
      figures: figuresCard(found, state, server.game || 'unknown game'),
      controls: controlsCard(server, found, buttons),
      details: found && detailsCard(server, found, state),
      issues: issuesCard(server),
    };
  }

  // On a wide window a server's page and a machine's overview are panels the user
  // arranges (dock.js). Which ones there are depends on the role, and PC health on
  // the Server Manager being new enough; dock.js keeps a layout saved without it.
  function dockPanels() {
    if (route.page === 'overview') return machineRow()?.partial ? null : overviewPanels();
    if (route.page !== 'server' || !machine() || !currentServer()) return null;
    const node = (id) => byId(id);
    return [
      { id: 'figures', title: 'Status' },
      { id: 'controls', title: 'Controls' },
      can('console') && { id: 'console', title: 'Console', nodes: [node('consolePanel'), node('viewFoot')] },
      can('players') && { id: 'players', title: 'Players', nodes: [node('playersPanel')] },
      can('quick-actions') && { id: 'quick', title: 'Quick actions', nodes: [node('quickPanel')] },
      { id: 'details', title: 'Details' },
      { id: 'issues', title: 'Errors and warnings' },
      { id: 'usage', title: 'History', nodes: [node('usagePanel')] },
    ].filter(Boolean);
  }

  function overviewPanels() {
    if (!machine() || !can('overview') || !isOnline() || !overview) return null;
    return [
      { id: 'cpu', title: 'CPU' },
      { id: 'ram', title: 'RAM' },
      { id: 'network', title: 'Network' },
      { id: 'drives', title: 'Drives' },
      { id: 'servers', title: 'Game servers' },
      { id: 'backups', title: 'Backups' },
      can('history') && { id: 'history', title: 'Recent actions' },
      can('console') && { id: 'log', title: 'Server Manager activity' },
      healthCard() && { id: 'health', title: 'PC health' },
    ].filter(Boolean);
  }

  // Status first, then the live figures.
  function figuresCard(found, state, game) {
    const running = state === 'online';
    const figure = (value, label) => el('div', 'figure', el('b', '', value), el('small', '', label));
    const total = overview?.ram?.totalMB;
    const dial = (label, ...args) => el('div', 'server-gauge', gaugePicture(label, ...args), el('small', '', label));
    const gauges = found && el('div', 'server-gauges',
      dial('CPU', running ? found.cpu : 0, 'gauge-cpu', running ? undefined : '–'),
      dial('RAM', running && total ? ((found.ramMB || 0) / total) * 100 : 0, 'gauge-ram',
        running ? `${((found.ramMB || 0) / 1024).toFixed(1)} GB` : '–'));
    const figures = found && el('div', 'figures',
      figure(running && found.players !== null && found.players !== undefined ? String(found.players) : '–', 'players'),
      figure(running && Number.isFinite(found.upSeconds) ? uptime(found.upSeconds) : '–', 'online for'));
    return el('div', 'card server-figures', ...[
      el('div', 'title-row', el('div', 'server-state', dot(state), STATUS[state]), el('div', 'dim', game)),
      found && phoneTabs(),
      gauges,
      figures,
    ].filter(Boolean));
  }

  // Phones only (css): the stats and the details share one space.
  let phoneTab = 'stats';
  function phoneTabs() {
    return el('div', 'phone-tabs', ...[['stats', 'Stats'], ['details', 'Details']].map(([tab, label]) => {
      const choice = button(`btn btn-ghost${phoneTab === tab ? ' active' : ''}`, label,
        () => { phoneTab = tab; draw(); }, `tab-${tab}`);
      choice.setAttribute('aria-pressed', String(phoneTab === tab));
      return choice;
    }));
  }

  function controlsCard(server, found, buttons) {
    window.RC_countdown.watch(machine().id, server, draw);
    const parts = [window.RC_countdown.banner(server, permitted('servers.power')), buttons].filter(Boolean);
    const refusal = loadingNotice(server);
    if (refusal) parts.push(refusal);
    // The live state, not the stored one, so it matches the Status card.
    const warning = window.RC_serverNote({ ...server, status: stateOf(server) });
    if (warning) parts.push(el('p', 'server-note', warning));
    if (typeof found?.autoRestart === 'boolean') {
      const box = el('input');
      box.type = 'checkbox';
      box.checked = found.autoRestart;
      box.disabled = !can('auto-restart');
      box.dataset.key = `auto-${server.id}`;
      box.addEventListener('change', () => {
        found.autoRestart = box.checked;   // keeps the tick through the next redraw
        act({ action: 'autorestart', gameServer: server.rsm_id, enabled: box.checked },
          `Auto-restart turned ${box.checked ? 'on' : 'off'} for ${server.name}.`);
      });
      parts.push(el('label', 'auto-restart', box, 'Restart if it crashes'));
    }
    if (server.rsm_id) {
      const allowed = permitted('settings_files.edit');
      parts.push(button(allowed ? 'btn btn-ghost' : 'btn btn-ghost is-locked', 'Settings files', () => {
        if (!allowed) return needs();
        window.RC_settingsFiles.open(machine(), server);
      }, `settings-${server.id}`));
      parts.push(button(can('files') ? 'btn btn-ghost' : 'btn btn-ghost is-locked', 'Files', () => {
        if (!can('files')) return needs();
        window.RC_files.open(machine(), server, permitted('files.manage'));
      }, `files-${server.id}`));
      parts.push(button(can('upkeep') ? 'btn btn-ghost' : 'btn btn-ghost is-locked', 'Backups and schedule', () => {
        if (!can('upkeep')) return needs('upkeep');
        window.RC_upkeep.open(machine(), server, stateOf(server) === 'offline', can('restore'));
      }, `upkeep-${server.id}`));
      parts.push(button(can('remove-server') ? 'btn btn-ghost' : 'btn btn-ghost is-locked', 'Remove server', () => {
        if (!can('remove-server')) return needs('remove-server');
        window.RC_removeServer.open(machine(), server, stateOf(server) === 'offline', () => go({ page: 'overview' }));
      }, `remove-${server.id}`));
    }
    return el('div', 'card server-controls', ...parts);
  }

  // What is wrong with this server: the machine's warnings that name it (the
  // backend sends those to admins only), then error and warning console lines.
  function issuesCard(server) {
    const named = (overview?.warnings ?? []).filter(w => w.includes(`"${server.name}"`))
      .map(text => ({ text, level: 'warn' }));
    const lines = can('console') ? [...(window.RC_consoleIssues?.() ?? [])].reverse() : [];
    const all = [...named, ...lines];
    if (!all.length && !can('console')) return null;
    const rows = all.length
      ? all.map(({ text, level }) => el('div', level === 'error' ? 'issue log-error' : 'issue log-warn', text))
      : [el('div', 'dim', 'None right now.')];
    return el('div', 'card server-issues',
      el('div', 'card-title', 'Errors and warnings'),
      el('div', 'issue-list', ...rows));
  }

  // Reference facts in four small sections of label and value rows. A missing
  // value shows as a dash, so the rows stay put from one server to the next.
  function detailsCard(server, found, state) {
    const row = (label, value, warn) => el('div', warn ? 'detail-row is-warn' : 'detail-row',
      el('b', '', label), el('span', '', value ?? '–'));
    const section = (title, ...rows) => el('section', 'detail-section', el('h3', '', title), ...rows);

    const plan = overview.backups;   // older Server Managers do not send this
    const next = plan?.next?.id === server.rsm_id
      ? new Date(plan.next.at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : null;
    const ram = overview.ram ?? {};
    const { schedule, connection } = found;
    const clock = (time) => time
      ? new Date(`1970-01-01T${time}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : 'Off';
    const change = can('history') ? (history_ ?? []).find(e => e.serverName === server.name) : null;

    const sections = [
      section('This server',
        row('Game', server.game),
        row('Memory share', state === 'online' && ram.totalMB ? `${Math.round(((found.ramMB || 0) / ram.totalMB) * 100)}%` : null),
        ...(can('history') ? [row('Last change', change
          ? `${change.username ?? 'Someone'} ${DID[change.action] ?? change.action.replace(/[._]/g, ' ')} it, ${since(change.created_at)}` : null)] : [])),
      section('Backups',
        row('Last backup', found.lastBackup ? since(found.lastBackup) : 'Never', !found.lastBackup),
        row('Next scheduled', next),
        row('Last result', found.backupFailed ? 'Failed' : found.lastBackup ? 'OK' : null, Boolean(found.backupFailed))),
      // Older Server Managers send neither schedule nor connection.
      section('Schedule',
        row('Daily restart', schedule ? clock(schedule.restartAt) : null),
        row('Automatic backups', !schedule ? null
          : schedule.backupEveryHours ? `Every ${schedule.backupEveryHours === 1 ? 'hour' : `${schedule.backupEveryHours} hours`}` : 'Off'),
        row('Backups kept', schedule ? `${schedule.backupCount} of ${schedule.keep}${schedule.backupCount ? `, ${size(schedule.backupBytes)}` : ''}` : null),
        row('Start after reboot', schedule ? (schedule.startAfterBoot ? 'On' : 'Off') : null)),
      section('Connection',
        row('Ports', connection?.ports?.length ? connection.ports.map(p => `${p.port} ${p.protocol}`).join(', ') : null),
        row('World or map', connection?.world),
        row('Max players', connection?.maxPlayers)),
    ];
    return el('div', 'card server-details', el('div', 'card-title', 'Details'), el('div', 'detail-grid', ...sections));
  }

  // ── Quick actions ────────────────────────────────────────────────────
  // Their own panel beside the console, which scrolls however many a game
  // has. Every game lists them in the same order: save, players, its own, then
  // the destructive ones.
  const quickPanel = byId('quickPanel');
  const rankOf = ({ label, command, confirm, danger }) => confirm || danger || DESTRUCTIVE.test(`${label} ${command}`) ? 3
    : /^save/i.test(label) ? 0 : /^list players/i.test(label) ? 1 : 2;

  function drawQuickMenu() {
    const server = route.page === 'server' ? currentServer() : null;
    const found = server && (overview?.servers ?? []).find(s => s.id === server.rsm_id);
    const actions = [...(found?.quickActions ?? [])].sort((a, b) => rankOf(a) - rankOf(b));
    // A docked panel stays put, and says so when the game has none.
    const docked = quickPanel.closest('.dk-host');
    quickPanel.hidden = !can('quick-actions') || (!actions.length && !docked);
    if (!actions.length) return byId('quickList').replaceChildren(...(docked ? [el('div', 'dim', 'No quick actions right now.')] : []));

    const ready = stateOf(server) === 'online';
    // Server Manager marks a command that needs a value with `input`: blanks at
    // the end are cut off, one in the middle stays as <blank>.
    const needsValue = ({ command, input }) => Boolean(input) || /<\w+>/.test(command);
    const run = async ({ label, command, input }) => {
      if (!can('quick-actions')) return needs('quick-actions');
      if (needsValue({ command, input })) {
        const box = byId('viewFoot').querySelector('.command-form input');
        if (!box) return;
        const blank = /<\w+>/.exec(command);
        box.value = blank ? command : `${command} `;
        box.focus();
        if (blank) box.setSelectionRange(blank.index, blank.index + blank[0].length);
        return toast(blank ? 'Fill in the parts between < and >, then press Send.' : `Type the ${input}, then press Send.`, 'success');
      }
      try {
        await relay({ action: 'command', gameServer: server.rsm_id, command });
        toast(`${label} sent. The answer shows in the console.`, 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    };
    const items = actions.map((action, i) => {
      const danger = rankOf(action) === 3;
      const label = action.label === 'Save' ? 'Save World' : needsValue(action) ? `${action.label}…` : action.label;
      const style = ['qa-item', danger && 'qa-danger', !can('quick-actions') && 'is-locked'].filter(Boolean).join(' ');
      const node = danger && !needsValue(action)   // filling the box sends nothing yet
        ? confirmButton(style, label, `quick-${server.id}-${i}`, () => run({ ...action, label }))
        : button(style, label, () => run({ ...action, label }), `quick-${server.id}-${i}`);
      node.disabled = !ready;
      return node;
    });
    if (!ready) items.unshift(el('div', 'dim', 'Start the server to use these.'));
    byId('quickList').replaceChildren(...items);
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

  // The player list and its window keep their own state outside the redraws.
  function drawPlayers() {
    const server = route.page === 'server' ? currentServer() : null;
    window.RC_players.sync(server?.rsm_id && can('players') ? {
      key: `${machine().id}:${server.rsm_id}`, serverId: server.rsm_id, online: stateOf(server) === 'online',
      relay, canOpen: can('player-actions'), deny: () => needs('player-actions'),
    } : null);
  }

  // The history asks the PC itself, so it only needs to know which server this is.
  function drawUsage() {
    const server = route.page === 'server' ? currentServer() : null;
    window.RC_usage.sync(server?.rsm_id ? {
      key: `${machine().id}:${server.rsm_id}`, machineId: machine().id, serverId: server.rsm_id, online: isOnline(),
    } : null);
  }

  let footFor = null;
  function drawFoot() {
    const server = route.page === 'server' ? currentServer() : null;
    window.RC_activityLog.sync(server && {
      machineId: machine().id, serverId: server.rsm_id, words: DID,
      allowed: can('history'), deny: () => needs('history'),
    });
    const wanted = server && window.RC_serverControls(server, dash().permissions()).includes('command') ? server.rsm_id : null;
    if (wanted === footFor) return;
    footFor = wanted;
    byId('viewFoot').replaceChildren(...(wanted ? [commandForm(server)] : []));
  }

  // ── System ────────────────────────────────────────────────────────────────
  function systemPage() {
    if (!can('system')) return [note('Your role in this organization does not include machine details.')];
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

  // ── Machines ──────────────────────────────────────────────────────────────
  function machinesPage() {
    const list = dash().machines();
    const rows = list.map(m => {
      const online = String(m.status || '').toLowerCase() === 'online';
      const added = m.created_at
        ? `added ${new Date(m.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}` : null;
      const about = el('div', 'machine-about',
        el('div', 'machine-name', dot(online ? 'online' : 'offline'), m.name),
        el('div', 'dim', [online ? 'Online' : 'Offline', added, m.description].filter(Boolean).join(' · ')));
      const owner = (id, className, label, run) => button(can(id) ? className : `${className} is-locked`, label,
        () => (can(id) ? run() : needs(id)), `${id}-${m.id}`);
      return el('div', 'card machine-row', about, el('div', 'btn-row',
        button('btn btn-ghost', 'Open', () => selectMachine(m), `open-${m.id}`),
        owner('setup', 'btn btn-ghost', 'Setup', () => window.RC_machineModals?.openTokens(m)),
        owner('remove-machine', 'btn mm-danger-btn', 'Remove', () => window.RC_machineModals?.openRemove(m))));
    });
    return [el('div', 'machine-list', ...rows,
      !list.length && note('This organization has no machines yet.'),
      el('div', 'btn-row', button(can('add-machine') ? 'btn btn-primary' : 'btn btn-ghost is-locked', '+ Add machine',
        () => (can('add-machine') ? window.RC_machineModals?.openAddMachine() : needs('add-machine')), 'machines-add')))];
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
      active: route.page !== 'machines' && m.id === machine()?.id,
      lead: [dot(String(m.status || '').toLowerCase() === 'online' ? 'online' : 'offline')],
      run: () => selectMachine(m),
      key: `machine-${m.id}`,
    }))];
    items.push(navButton('+ Add machine', { gate: 'add-machine', run: () => window.RC_machineModals?.openAddMachine() }));
    items.push(navButton('Manage machines', { active: route.page === 'machines', run: () => go({ page: 'machines' }) }));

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
        items.push(navButton('+ Add server', { sub: true, gate: 'add-server', run: addServer }));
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
    const logBox = document.querySelector('.ov-log .log-box');
    const scrolled = ['.ov-backups', '.ov-history', '.issue-list', '.dk-servers', '.dk-backups', '.dk-history', '.dk-drives', '.dk-health']
      .map(name => [name, document.querySelector(name)?.scrollTop ?? 0]);
    const logAt = logBox && logBox.scrollHeight - logBox.scrollTop > logBox.clientHeight + 24 ? logBox.scrollTop : null;

    drawSidebar();
    let content = [];
    if (route.page === 'machines') content = machinesPage();
    else if (!machine()) {
      content = [note(dash().machines().length ? 'Pick a machine on the left.'
        : can('add-machine') ? 'No machines yet. Use “Add machine” on the left to connect your first one.'
        : 'This organization has no machines yet.')];
    } else if (route.page === 'overview') content = overviewPage();
    else if (route.page === 'server') content = serverPage();
    else if (route.page === 'system') content = systemPage();
    const hosts = window.RC_dock?.show(dockPanels());
    if (hosts && route.page === 'overview') {
      const parts = overviewParts();
      for (const [id, host] of Object.entries(hosts)) {
        host.replaceChildren(parts[id] || el('p', 'dim', id === 'drives' ? 'No drives reported.' : 'Nothing to show yet.'));
      }
      content = [parts.warnings];
    } else if (hosts) {
      const parts = serverParts(currentServer());
      for (const id of ['figures', 'controls', 'details', 'issues']) {
        hosts[id].replaceChildren(parts[id] || el('p', 'dim', id === 'details' ? 'Waiting for Server Manager…' : 'None right now.'));
      }
      content = [];
    }
    byId('view').replaceChildren(...content.filter(Boolean));
    byId('view').dataset.tab = phoneTab;
    drawFoot();
    drawQuickMenu();
    drawPlayers();
    drawUsage();

    const server = route.page === 'server' ? currentServer() : null;
    byId('pageTitle').textContent = route.page === 'machines' ? 'Machines'
      : !machine() ? 'Dashboard'
      : route.page === 'overview' ? `${machine().name} overview`
      : route.page === 'server' ? server?.name ?? 'Server'
      : TITLES[route.page];
    byId('pageCount').textContent = route.page !== 'machines' && machine() && servers
      ? `${servers.filter(s => stateOf(s) === 'online').length} of ${servers.length} online` : '';

    const log = document.querySelector('.ov-log .log-box');
    if (log) log.scrollTop = logAt ?? log.scrollHeight;
    for (const [name, top] of scrolled) { const node = document.querySelector(name); if (node) node.scrollTop = top; }
    if (focused) document.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }

  window.RC_dock?.onWidthChange(() => draw());

  // New error or warning lines show on the server page without waiting for the
  // next refresh; a burst of them redraws once.
  let issuesTimer = null;
  window.addEventListener('rc:console-issues', () => {
    if (route.page !== 'server' || issuesTimer) return;
    issuesTimer = setTimeout(() => { issuesTimer = null; if (route.page === 'server') draw(); }, 500);
  });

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
    if (next.page === 'machines') base.push('machines');
    else if (machine()) {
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
    if (section === 'machines' && !slug) next.page = 'machines';
    else if (wanted && page === 'servers') Object.assign(next, id ? { page: 'server', serverId: id } : { page: 'consoles' });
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
    window.RC_health.forget();
    allWarnings = false;
    net.length = 0;
    armed = null;
    loading = null;
    window.RC_countdown.forget();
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
    loadHealth();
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
    // A machine that went away is checked afresh when it is back.
    if (!isOnline()) window.RC_health.forget();
    else loadHealth();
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
  function init() {
    drawWeb();
    restore();
    window.addEventListener('popstate', onPopState);
    setInterval(tick, SERVERS_MS);
    setInterval(() => { if (!document.hidden) loadOverview(); }, OVERVIEW_MS);
    setInterval(() => { if (!document.hidden) loadHistory(); }, HISTORY_MS);
  }

  window.RC_view = {
    init,
    // After a machine was added or deleted.
    refresh: () => restore(false),
    open: (m) => selectMachine(m),
  };
}());
