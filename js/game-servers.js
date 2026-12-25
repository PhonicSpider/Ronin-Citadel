// Game server panel: the servers of the chosen machine, with start, stop, restart
// and console commands. Commands go through the portal relay to the machine's RSM;
// the answer is only an acknowledgement, so the new state arrives a moment later
// and the list is read again.

(function () {
  const STATUS = { online: 'Online', starting: 'Starting', offline: 'Offline', unreachable: "Can't reach this server" };

  // Buttons for one server. The relay allows these to admins and owners only.
  function serverControls(server, role) {
    if (!server?.rsm_id || (role !== 'admin' && role !== 'owner')) return [];
    const status = String(server.status || '').toLowerCase();
    if (status === 'online')   return ['stop', 'restart', 'command'];
    if (status === 'starting') return ['stop', 'restart'];
    if (status === 'unreachable') return [];   // the agent could not report it
    return ['start'];
  }
  window.RC_serverControls = serverControls;

  const panel = document.getElementById('serversPanel');
  if (!panel) return;
  const list  = document.getElementById('serversList');
  const title = document.getElementById('serversPanelTitle');

  // 10 s keeps an open panel well inside the API rate limit (300 per 15 minutes).
  const REFRESH_MS = 10_000;
  const AFTER_ACTION_MS = [1500, 5000];
  const LABELS = { start: 'Start', stop: 'Stop', restart: 'Restart' };
  const DONE   = { start: 'Start sent', stop: 'Stop sent', restart: 'Restart sent' };

  let _machine = null;
  let _timer = null;
  let _gen = 0;            // replies for an earlier machine are dropped
  const _rows = new Map(); // server id -> its row, kept so typing survives a refresh

  const toast = (message, type) => window.RC_showToast?.(message, type);
  const role = () => window.RC_dashboard?.role();

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;   // names come from the agent
    return node;
  }

  function note(text, isError) {
    _rows.clear();
    list.replaceChildren(el('div', isError ? 'gs-note gs-error' : 'gs-note', text));
  }

  async function send(body) {
    const res  = await RC.apiFetch(`/api/agent/${encodeURIComponent(_machine.id)}/command`, { method: 'POST', body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
    return json.data;
  }

  function refreshSoon() {
    const gen = _gen;
    AFTER_ACTION_MS.forEach(ms => setTimeout(() => { if (gen === _gen) refresh(); }, ms));
  }

  async function act(action, server, button) {
    // Stop and restart drop the players, so they take a second click.
    if (action !== 'start' && button.dataset.armed !== '1') {
      button.dataset.armed = '1';
      button.textContent = `Confirm ${action}?`;
      setTimeout(() => { button.dataset.armed = ''; button.textContent = LABELS[action]; }, 3000);
      return;
    }
    button.dataset.armed = '';
    button.textContent = LABELS[action];
    button.disabled = true;
    try {
      await send({ action, gameServer: server.rsm_id });
      toast(`${DONE[action]} to ${server.name}.`, 'success');
      refreshSoon();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      button.disabled = false;
    }
  }

  function commandForm(server) {
    const form = el('form', 'gs-command');
    const input = el('input', 'gs-input');
    input.type = 'text';
    input.maxLength = 500;
    input.placeholder = 'Console command';
    input.maxLength = 2000;
    input.setAttribute('aria-label', `Console command for ${server.name}`);
    const button = el('button', 'btn btn-ghost fw-btn', 'Send');
    button.type = 'submit';
    form.append(input, button);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const command = input.value.trim();
      if (!command || button.disabled) return;
      button.disabled = true;
      try {
        await send({ action: 'command', gameServer: server.rsm_id, command });
        input.value = '';
        toast(`Command sent to ${server.name}.`, 'success');
      } catch (err) {
        toast(err.message, 'error');   // the text stays, to try again
      } finally {
        button.disabled = false;
      }
    });
    return form;
  }

  function buildRow(server, controls) {
    const row = el('div', 'gs-server');
    const head = el('div', 'gs-head');
    const info = el('div', 'fw-rule-info');
    info.append(el('span', 'fw-rule-name', server.name), el('span', 'fw-rule-meta', server.game || 'unknown game'));
    const found = String(server.status || '').toLowerCase();
    const status = STATUS[found] ? found : 'offline';
    head.append(info, el('span', `gs-status gs-${status}`, STATUS[status]));
    const actions = el('div', 'fw-rule-actions');
    for (const action of controls.filter(c => c !== 'command')) {
      const button = el('button', action === 'start' ? 'btn btn-ghost fw-btn' : 'btn fw-btn fw-btn-danger', LABELS[action]);
      button.type = 'button';
      button.addEventListener('click', () => act(action, server, button));
      actions.append(button);
    }
    row.append(head);
    if (actions.childElementCount) row.append(actions);
    if (controls.includes('command')) row.append(commandForm(server));
    return row;
  }

  function render(servers) {
    if (!servers.length) return note('No game servers yet. Add one in Ronin Server Manager on this machine.');
    if (!_rows.size) list.replaceChildren();
    const seen = new Set();
    for (const server of servers) {
      seen.add(server.id);
      const controls = serverControls(server, role());
      const key = [server.name, server.game, server.status, ...controls].join('|');
      const old = _rows.get(server.id);
      if (old?.key === key) continue;               // unchanged: leave it alone
      const node = buildRow(server, controls);
      if (old) old.node.replaceWith(node); else list.append(node);
      _rows.set(server.id, { key, node });
    }
    for (const [id, row] of _rows) if (!seen.has(id)) { row.node.remove(); _rows.delete(id); }
  }

  async function refresh() {
    if (!_machine) return;
    const gen = _gen;
    try {
      const res  = await RC.apiFetch(`/api/servers?machineId=${encodeURIComponent(_machine.id)}`);
      const data = await res.json().catch(() => ({}));
      if (gen !== _gen) return;
      if (!res.ok) return note(data.error || `Could not load servers (${res.status}).`, true);
      render(data.servers ?? []);
    } catch (err) {
      if (gen === _gen) note(err.message || 'Could not load servers.', true);
    }
  }

  function open(machine) {
    close();
    _machine = machine;
    title.textContent = `Game servers: ${machine.name}`;
    panel.hidden = false;
    panel.classList.add('open');
    note('Loading…');
    refresh();
    _timer = setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);
  }

  function close() {
    _gen++;
    _machine = null;
    clearInterval(_timer);
    _rows.clear();
    if (!panel.classList.contains('open')) return;
    panel.classList.remove('open');
    setTimeout(() => { if (!_machine) panel.hidden = true; }, 250);
  }

  document.getElementById('serversClose').addEventListener('click', close);
  document.getElementById('serversRefresh').addEventListener('click', refresh);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  window.RC_gameServers = { open, close };
})();
