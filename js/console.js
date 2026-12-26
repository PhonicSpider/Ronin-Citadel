// console.js — SSE console stream consumer for Ronin Citadel.
//
// Uses fetch() + ReadableStream rather than the native EventSource so the
// in-memory access token can be sent as a normal `Authorization: Bearer` header
// (via RC.apiFetch, which also refreshes on 401). This keeps the token out of
// the URL/query string — EventSource cannot set headers, which is why the legacy
// ?token= fallback existed. No token ever lands in access logs or history here.
//
// Backend stream: GET /api/agent/:machineId/stream — emits default `data:` frames
// of JSON { type: 'console_output' | 'status_update' | 'perf_update' | 'connected'
// | 'agent_connected' | 'agent_disconnected', ... }.
//
// The stream only carries lines produced after it connects, so on open the console
// also loads each game server's recent output (the `logs` relay, last 200 lines the
// RSM keeps per server) and shows it above the live lines. Lines are prefixed with
// the game server's name because one machine can run several.
//
// Public API: window.RC_openConsole(machineId, label, serverId?), window.RC_closeConsole().
// With a serverId only that server's lines are shown.
// window.RC_consoleIssues() gives the latest error and warning lines of game
// output; an 'rc:console-issues' event says they changed.

(function () {
  'use strict';

  const panel    = document.getElementById('consolePanel');
  const output   = document.getElementById('consoleOutput');
  const title    = document.getElementById('consolePanelTitle');
  const filter   = document.getElementById('consoleFilter');

  if (!panel) return; // page has no console panel

  let _abort      = null;   // AbortController for the active stream
  let _machineId  = null;
  let _closed     = true;
  let _only       = null;   // one server's id, or null for all of them
  let _filter     = 'all';
  let _autoScroll = true;
  let _retry      = 1000;   // reconnect backoff (ms), capped
  const _buffer   = [];     // { text, level }
  const MAX_LINES = 2000;
  let _gen         = 0;     // bumped on open and close so late history replies are dropped
  let _serverNames = {};    // RSM server id -> display name

  // ── Open / close ──────────────────────────────────────────────────────────
  function openConsole(machineId, label, serverId = null) {
    closeConsole();
    _only      = serverId;
    _machineId = machineId;
    _closed    = false;
    _retry     = 1000;
    _gen++;
    _serverNames = {};
    title.textContent = `Console — ${label || machineId}`;
    panel.hidden = false;
    _buffer.length = 0;
    output.textContent = '';
    _issuesChanged();
    _connect();
    _loadHistory(machineId, _gen);
  }

  function closeConsole() {
    _closed = true;
    _gen++;
    if (_abort) { try { _abort.abort(); } catch {} _abort = null; }
    panel.hidden = true;
  }

  // ── Recent history ───────────────────────────────────────────────────────────
  function _prefix(serverId, line) {
    const name = _serverNames[serverId];
    return name ? `[${name}] ${line}` : line;
  }

  // One request: the backend asks the agent for every server's recent output.
  async function _loadHistory(machineId, gen) {
    let servers = [];
    let failure = null;
    try {
      const res  = await RC.apiFetch(`/api/agent/${encodeURIComponent(machineId)}/history`);
      const data = await res.json().catch(() => ({}));
      if (res.ok) servers = data.servers ?? [];
      else failure = data.error || `HTTP ${res.status}`;
    } catch (err) {
      failure = err.message || 'network error';
    }
    if (gen !== _gen) return;

    servers.forEach(s => { _serverNames[s.id] = s.name; });
    const perServer = servers.filter(s => !_only || s.id === _only).map(s => {
      if (s.error) failure = failure || `${s.name}: ${s.error}`;
      return String(s.log || '').split('\n').filter(Boolean)
        .map(line => ({ text: _only ? line : _prefix(s.id, line), level: _classify(line), game: true }));
    });

    const history = perServer.flat();
    if (history.length) {
      history.push({ text: '── recent output above · live below ──', level: 'info' });
    } else {
      history.push({ text: failure ? `[recent output unavailable: ${failure}]` : '[no recent output to show]', level: failure ? 'warn' : 'info' });
    }
    _buffer.unshift(...history);
    if (_buffer.length > MAX_LINES) _buffer.splice(0, _buffer.length - MAX_LINES);
    _redraw();
    _issuesChanged();
  }

  // ── Streaming connection ────────────────────────────────────────────────────
  async function _connect() {
    if (_closed || !_machineId) return;
    const gen = _gen;   // a stream from an earlier open must not reconnect or write after a newer open
    _abort = new AbortController();

    let res;
    try {
      res = await RC.apiFetch(`/api/agent/${encodeURIComponent(_machineId)}/stream`, {
        headers: { Accept: 'text/event-stream' },
        signal: _abort.signal,
      });
    } catch {
      return _scheduleReconnect(gen);
    }
    if (gen !== _gen) return;

    if (!res || !res.ok || !res.body) {
      _note(`[console unavailable: ${res ? 'HTTP ' + res.status : 'network error'}]`, 'error');
      // A refusal (no longer allowed, too many windows) will not fix itself by retrying.
      if (res && [401, 403, 404, 429].includes(res.status)) return;
      return _scheduleReconnect(gen);
    }

    _retry = 1000; // healthy connection — reset backoff
    const reader  = res.body.getReader();
    const decoder = new TextDecoder();
    let bufferStr = '';

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done || gen !== _gen) break;
        bufferStr += decoder.decode(value, { stream: true });

        // SSE frames are separated by a blank line.
        let sep;
        while ((sep = bufferStr.indexOf('\n\n')) !== -1) {
          const frame = bufferStr.slice(0, sep);
          bufferStr = bufferStr.slice(sep + 2);
          _handleFrame(frame);
        }
      }
    } catch {
      // aborted or network drop — fall through to reconnect
    }

    if (gen === _gen) _scheduleReconnect(gen);
  }

  function _scheduleReconnect(gen) {
    if (_closed || gen !== _gen) return;
    _note(`[connection lost — reconnecting in ${Math.round(_retry / 1000)}s…]`, 'warn');
    setTimeout(() => {
      if (gen !== _gen) return;
      _retry = Math.min(_retry * 2, 30000);
      _connect();
    }, _retry);
  }

  // ── Frame parsing ───────────────────────────────────────────────────────────
  function _handleFrame(frame) {
    // A frame may contain comment lines (": ka") and one or more data: lines.
    const dataLines = frame.split('\n')
      .filter(l => l.startsWith('data:'))
      .map(l => l.slice(5).trimStart());
    if (!dataLines.length) return;

    let msg;
    try { msg = JSON.parse(dataLines.join('\n')); } catch { return; }

    switch (msg.type) {
      case 'console_output':
        _handleLine(msg.line ?? msg.data ?? '', msg.serverId);
        break;
      case 'connected':
        _note(`[connected — agent ${msg.agentOnline ? 'online' : 'offline'}]`, 'info');
        break;
      case 'agent_connected':
        _note('[agent connected]', 'info');
        break;
      case 'agent_disconnected':
        _note('[agent disconnected]', 'warn');
        break;
      // status_update / perf_update are surfaced elsewhere (sidebar) — ignore here.
      default:
        break;
    }
  }

  // ── Rendering ────────────────────────────────────────────────────────────────
  function _handleLine(rawText, serverId) {
    if (_only && serverId !== _only) return;
    String(rawText).split('\n').forEach(line => {
      if (line === '') return;
      const level = _classify(line);
      _note(_only ? line : _prefix(serverId, line), level, true);
      if (level !== 'info') _issuesChanged();
    });
  }

  // Status notes and game output share one buffer so a filter change or the
  // history arriving redraws everything in order.
  function _note(text, level, game = false) {
    _buffer.push({ text, level, game });
    if (_buffer.length > MAX_LINES) _buffer.shift();
    if (_filter === 'all' || level === _filter) _appendLine(text, level);
  }

  function _appendLine(text, level) {
    const span = document.createElement('span');
    span.textContent = text + '\n';
    span.className   = `log-line log-${level}`;
    output.appendChild(span);
    while (output.childNodes.length > MAX_LINES) output.removeChild(output.firstChild);
    if (_autoScroll) output.scrollTop = output.scrollHeight;
  }

  function _classify(text) {
    const t = text.toLowerCase();
    if (t.includes('error') || t.includes('exception') || t.includes('fatal')) return 'error';
    if (t.includes('warn')) return 'warn';
    return 'info';
  }

  function _redraw() {
    output.textContent = '';
    _buffer
      .filter(e => _filter === 'all' || e.level === _filter)
      .forEach(e => _appendLine(e.text, e.level));
  }

  // The portal's own notes (connected, reconnecting) are not the server's.
  function _issues() {
    return _buffer.filter(e => e.game && e.level !== 'info').slice(-50)
      .map(({ text, level }) => ({ text, level }));
  }
  const _issuesChanged = () => window.dispatchEvent(new Event('rc:console-issues'));

  // ── Events ────────────────────────────────────────────────────────────────
  filter?.addEventListener('change', () => { _filter = filter.value; _redraw(); });

  output?.addEventListener('scroll', () => {
    _autoScroll = output.scrollHeight - output.scrollTop <= output.clientHeight + 32;
  });

  // ── Expose ──────────────────────────────────────────────────────────────────
  window.RC_openConsole  = openConsole;
  window.RC_closeConsole = closeConsole;
  window.RC_consoleIssues = _issues;
}());
