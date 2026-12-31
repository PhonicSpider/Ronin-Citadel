// history.js — a server's player and performance history. Server Manager keeps it
// on the PC; this asks when the page is opened. Player names go in as text only.
//
// Public API: window.RC_usage.sync(context | null), called on every redraw.
//   context: { key, machineId, serverId, online }

(function () {
  'use strict';

  const panel = document.getElementById('usagePanel');
  if (!panel) return;

  const RANGES = [['24h', '24 hours', 86400], ['7d', '7 days', 7 * 86400], ['30d', '30 days', 30 * 86400]];
  const SVG = 'http://www.w3.org/2000/svg';
  const SHOWN_PLAYERS = 5;
  const SHOWN_EVENTS = 5;
  const DAY_MS = 86400000;
  const KINDS = { crash: ['C', 'Crashed', 'Server crashed'], start: ['S', 'Started or restarted', 'Server started'], update: ['U', 'Game updated', 'Game updated'], backup: ['B', 'Backup made', 'Backup made'] };

  let ctx = null;
  let range = '24h';
  let data = null;      // the last answer
  let problem = null;   // shown instead of the charts
  let everyone = false; // the time played list is opened out
  let everything = false; // the list of events is opened out
  let confirming = false; // Clear history was pressed
  let asked = 0;        // only the latest answer is used
  let drawnWidth = 0;
  let refused = '';    // why the last clear did not happen

  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  }
  function svg(tag, attributes, text) {
    const node = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(className, label, run) {
    const node = el('button', className, label);
    node.type = 'button';
    node.addEventListener('click', run);
    return node;
  }

  const duration = (seconds) => `${Math.floor(seconds / 3600)} h ${String(Math.floor(seconds / 60) % 60).padStart(2, '0')} m`;
  const clock = (date, long) => date.toLocaleString([], long
    ? { month: 'short', day: 'numeric', ...(range === '30d' ? {} : { hour: '2-digit', minute: '2-digit' }) }
    : range === '24h' ? { hour: '2-digit', minute: '2-digit' } : { month: 'short', day: 'numeric' });
  // A round top for the players axis: 5, 10, 20, 40, 80 …
  const roundTop = (most) => { let top = 5; while (top < most) top *= 2; return top; };

  const bytes = (value) => (value === null ? '–' : value >= 1e9 ? `${Math.round(value / 1e8) / 10} GB` : `${Math.round(value / 1e6)} MB`);
  const day = (date) => date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  const eventTime = (at) => new Date(at).toLocaleString([], range === '24h'
    ? { hour: '2-digit', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const badge = (kind) => el('b', `hy-badge hy-${kind}`, KINDS[kind][0]);

  // One measure over time. Points that are missing leave a gap: the server was
  // off. `events` are marked above the line. `days` draws daily sizes instead.
  function chart(title, values, top, unit, width, { events = [], days = false } = {}) {
    const H = 160, L = 46, R = 8, T = events.length ? 26 : 8, B = 20;
    const end = Date.now();
    const start = days ? Math.min(...values.map(([at]) => Date.parse(at))) : end - RANGES.find(([id]) => id === range)[2] * 1000;
    const step = days ? DAY_MS / 1000 : data.step;
    const x = (time) => L + (width - L - R) * Math.min(1, Math.max(0, (time - start) / Math.max(1, end - start)));
    const y = (value) => T + (H - T - B) * (1 - Math.min(1, value / top));
    const points = values.map(([at, value]) => ({ time: Date.parse(at), value })).filter((p) => p.time >= start - step * 1000);

    const root = svg('svg', { width, height: H, role: 'img', 'aria-label': points.length
      ? `${title}: highest ${Math.round(Math.max(...points.map((p) => p.value)) * 10) / 10}${unit}` : `${title}: nothing recorded` });
    for (const share of [0, 0.5, 1]) {
      root.append(svg('line', { x1: L, x2: width - R, y1: y(top * share), y2: y(top * share), class: 'hy-grid' }),
        svg('text', { x: L - 6, y: y(top * share) + 4, 'text-anchor': 'end' }, `${Math.round(top * share * 10) / 10}${unit}`));
    }
    const labels = width < 360 ? 3 : 5;
    for (let i = 0; i < labels; i++) {
      const time = start + (end - start) * (i / (labels - 1));
      root.append(svg('text', { x: x(time), y: H - 5, 'text-anchor': i === 0 ? 'start' : i === labels - 1 ? 'end' : 'middle' },
        i === labels - 1 ? (days ? 'today' : 'now') : days ? day(new Date(time)) : clock(new Date(time))));
    }

    const runs = [];
    points.forEach((point, i) => {
      if (i === 0 || point.time - points[i - 1].time > step * (days ? 2500 : 1500)) runs.push([]);
      runs[runs.length - 1].push(point);
    });
    for (const run of runs) {
      if (run.length === 1) { root.append(svg('circle', { cx: x(run[0].time), cy: y(run[0].value), r: 2, class: 'hy-dot' })); continue; }
      const path = run.map((p, i) => `${i ? 'L' : 'M'}${x(p.time).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
      root.append(svg('path', { d: `${path} L${x(run[run.length - 1].time).toFixed(1)},${y(0)} L${x(run[0].time).toFixed(1)},${y(0)}Z`, class: 'hy-fill' }),
        svg('path', { d: path, class: 'hy-line' }));
    }
    for (let i = 1; !days && i < runs.length; i++) {
      const from = x(runs[i - 1][runs[i - 1].length - 1].time), to = x(runs[i][0].time);
      if (to - from > 24) root.append(svg('text', { x: (from + to) / 2, y: y(top * 0.12), 'text-anchor': 'middle' }, 'off'));
    }

    // Crashes are placed first; a badge that would sit on another is left out.
    const placed = [];
    for (const event of [...events].sort((a, b) => (b.kind === 'crash') - (a.kind === 'crash'))) {
      const time = Date.parse(event.at);
      if (time < start) continue;
      const at = x(time);
      root.append(svg('line', { x1: at, x2: at, y1: T, y2: y(0), class: 'hy-event' }));
      if (placed.some((other) => Math.abs(other - at) < 18)) continue;
      placed.push(at);
      const mark = svg('g', { class: `hy-mark hy-${event.kind}` });
      mark.append(svg('title', {}, `${eventTime(event.at)} · ${KINDS[event.kind][2]}`),
        svg('rect', { x: at - 8, y: 3, width: 16, height: 16, rx: 4 }),
        svg('text', { x: at, y: 15, 'text-anchor': 'middle' }, KINDS[event.kind][0]));
      root.append(mark);
    }

    // Pointing at the chart reads the nearest value.
    const hover = svg('g', { class: 'hy-hover' });
    root.append(hover);
    root.addEventListener('pointermove', (event) => {
      const at = event.clientX - root.getBoundingClientRect().left;
      let near = null;
      for (const point of points) if (!near || Math.abs(x(point.time) - at) < Math.abs(x(near.time) - at)) near = point;
      if (!near) return;
      const text = `${days ? day(new Date(near.time)) : clock(new Date(near.time), true)} · ${Math.round(near.value * 10) / 10}${unit || ' players'}`;
      const boxWidth = text.length * 6.4 + 14;
      const boxX = Math.min(width - boxWidth - 2, Math.max(L, x(near.time) - boxWidth / 2));
      hover.replaceChildren(
        svg('line', { x1: x(near.time), x2: x(near.time), y1: T, y2: y(0), class: 'hy-cross' }),
        svg('circle', { cx: x(near.time), cy: y(near.value), r: 4, class: 'hy-dot' }),
        svg('rect', { x: boxX, y: T, width: boxWidth, height: 20, rx: 4, class: 'hy-tip' }),
        svg('text', { x: boxX + boxWidth / 2, y: T + 14, 'text-anchor': 'middle', class: 'hy-tip-text' }, text));
    });
    root.addEventListener('pointerleave', () => hover.replaceChildren());
    return root;
  }

  function timePlayed() {
    const most = data.played[0]?.seconds || 1;
    const shown = everyone ? data.played : data.played.slice(0, SHOWN_PLAYERS);
    const rows = shown.map((player) => {
      const bar = el('i', '');
      bar.style.width = `${(player.seconds / most) * 100}%`;
      return el('li', '', el('span', 'hy-name', player.name), el('span', 'hy-track', bar), el('span', '', duration(player.seconds)));
    });
    const more = data.played.length > SHOWN_PLAYERS && button('btn btn-ghost', everyone ? 'Show fewer' : `Show all ${data.played.length}`, () => { everyone = !everyone; draw(); });
    return el('div', 'hy-card', el('h4', '', 'Time played'),
      rows.length ? el('ul', 'hy-bars', ...rows) : el('p', 'dim', 'No one has played in this time.'), ...(more ? [more] : []));
  }

  function happened() {
    const all = [...data.events].reverse();
    const rows = (everything ? all : all.slice(0, SHOWN_EVENTS)).map((event) => el('li', '', badge(event.kind),
      el('span', 'dim', eventTime(event.at)), el('span', '', `${KINDS[event.kind][2]}${event.bytes ? ` (${bytes(event.bytes)})` : ''}`)));
    const more = all.length > SHOWN_EVENTS && button('btn btn-ghost', everything ? 'Show fewer' : `Show all ${all.length}`, () => { everything = !everything; draw(); });
    return el('div', 'hy-card', el('h4', '', 'What happened'),
      rows.length ? el('ul', 'hy-log', ...rows) : el('p', 'dim', 'Nothing happened in this time.'), ...(more ? [more] : []));
  }

  // The last start-ups, one bar each.
  function startups(width) {
    const H = 150, L = 46, R = 8, T = 8, B = 20;
    const most = Math.max(10, ...data.starts.map((s) => s.seconds));
    const top = Math.ceil(most / 30) * 30;
    const y = (value) => T + (H - T - B) * (1 - value / top);
    const slot = (width - L - R) / data.starts.length;
    const root = svg('svg', { width, height: H, role: 'img', 'aria-label': `Start-up times, latest ${data.starts.at(-1).seconds} seconds` });
    for (const share of [0, 0.5, 1]) {
      root.append(svg('line', { x1: L, x2: width - R, y1: y(top * share), y2: y(top * share), class: 'hy-grid' }),
        svg('text', { x: L - 6, y: y(top * share) + 4, 'text-anchor': 'end' }, `${Math.round(top * share)} s`));
    }
    data.starts.forEach((s, i) => {
      const bar = svg('rect', { x: L + slot * i + 3, y: y(s.seconds), width: Math.max(2, Math.min(40, slot - 6)), height: y(0) - y(s.seconds), rx: 3, class: 'hy-bar' });
      bar.append(svg('title', {}, `${day(new Date(s.at))} · ${s.seconds} s`));
      root.append(bar);
    });
    root.append(svg('text', { x: L, y: H - 5 }, data.starts.length > 1 ? `${data.starts.length} starts ago` : ''),
      svg('text', { x: width - R, y: H - 5, 'text-anchor': 'end' }, 'latest'));
    return root;
  }

  // Disk space: today's figures, then how each has changed.
  function disk(draws) {
    const sizes = data.sizes;
    const last = sizes.at(-1);
    const span = Math.round((Date.parse(last.at) - Date.parse(sizes[0].at)) / DAY_MS);
    const change = (key) => {
      const before = sizes[0][key];
      if (!span || before === null || last[key] === null) return '';
      const difference = last[key] - before;
      return `${difference < 0 ? '−' : '+'}${bytes(Math.abs(difference))} in ${span} day${span === 1 ? '' : 's'}`;
    };
    const tile = (label, value, note) => el('div', 'hy-card', el('small', 'dim', label), el('b', '', value), el('small', 'dim', note));
    const freeLabel = last.drive ? `Free on drive ${last.drive}` : 'Free on the drive';
    const tiles = el('div', 'hy-tiles',
      tile('World save', bytes(last.world), change('world')), tile('Log files', bytes(last.logs), change('logs')),
      tile('Backups', bytes(last.backups), `${last.backupCount} backup${last.backupCount === 1 ? '' : 's'}`),
      tile('Server folder', bytes(last.folder), change('folder')), tile(freeLabel, bytes(last.free), change('free')));
    const charts = el('div', 'hy-charts');
    for (const [key, title] of [['world', 'World save'], ['logs', 'Log files'], ['backups', 'Backups'], ['free', freeLabel]]) {
      const known = sizes.filter((s) => s[key] !== null);
      if (known.length < 2) continue;
      const most = Math.max(...known.map((s) => s[key]));
      const [divisor, unit] = most >= 1e9 ? [1e9, ' GB'] : [1e6, ' MB'];
      const node = el('div', 'hy-card', el('h4', '', title));
      charts.append(node);
      draws.push([node, (width) => chart(title, known.map((s) => [s.at, s[key] / divisor]), roundTop(Math.ceil(most / divisor)), unit, width, { days: true })]);
    }
    return [el('h4', 'hy-sec', 'Disk space ', el('small', 'dim', 'measured once a day, last 30 days')), tiles,
      charts.childElementCount ? charts : el('p', 'dim', 'Charts appear after two days of measurements.')];
  }

  async function clearHistory(send) {
    send.disabled = true;
    const mine = asked;
    try {
      const res = await RC.apiFetch(`/api/agent/${encodeURIComponent(ctx.machineId)}/usage/clear`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ gameServer: ctx.serverId }),
      });
      const json = await res.json().catch(() => ({}));
      if (mine !== asked) return;
      if (res.ok) { confirming = false; load(); return; }
      refused = json.error || `Request failed (${res.status})`;
    } catch (err) {
      if (mine !== asked) return;
      refused = err.message;
    }
    draw();
  }

  function clearing() {
    if (!data.canClear) return [];
    if (!confirming) return [button('btn btn-ghost hy-clear', 'Clear history', () => { confirming = true; refused = ''; draw(); })];
    const yes = button('btn btn-primary', 'Clear history', () => clearHistory(yes));
    return [el('div', 'hy-card', el('b', '', 'Clear history'),
      el('p', 'dim', "Removes this server's players, charts, events and sizes from your PC. Your server, world and backups are not touched. This cannot be undone."),
      ...(refused ? [el('p', 'hy-off', refused)] : []),
      el('div', 'hy-ranges', yes, button('btn btn-ghost', 'Keep it', () => { confirming = false; draw(); })))];
  }

  function body() {
    if (problem) return [el('div', problem.warn ? 'hy-off' : 'dim', ...problem.lines)];
    if (!data) return [el('div', 'dim', 'Asking Server Manager…')];

    const tile = (label, value) => el('div', 'hy-card', el('small', 'dim', label), el('b', '', value));
    const counted = (value) => (value === null ? '–' : String(value));
    const tiles = el('div', 'hy-tiles',
      tile('Most on at once', counted(data.peakPlayers)),
      tile('Different players', counted(data.uniquePlayers)),
      tile('Time running', duration(data.secondsRunning)));
    // Server Manager 1.12.35 and newer also sends events, start-ups and sizes.
    const events = data.events || [];
    if (data.events) tiles.append(tile('Crashes', String(events.filter((e) => e.kind === 'crash').length)));
    if (data.starts?.length) {
      const took = data.starts.at(-1).seconds;
      tiles.append(tile('Last start took', took < 60 ? `${took} s` : `${Math.floor(took / 60)} m ${took % 60} s`));
    }
    if (!data.points.length && !events.length && !data.sizes?.length) {
      return [tiles, el('p', 'dim', 'Nothing was recorded in this time. History starts when Server Manager begins keeping it.')];
    }

    const charts = el('div', 'hy-charts');
    const card = (title) => {
      const node = el('div', 'hy-card', el('h4', '', title));
      charts.append(node);
      return node;
    };
    const plots = [];
    const plot = (title, values, top, unit) => plots.push([card(title), (width) => chart(title, values, top, unit, width, { events })]);
    const players = data.points.filter((p) => p.players !== null).map((p) => [p.at, p.players]);
    if (players.length) plot('Players online', players, roundTop(data.peakPlayers ?? 0), '');
    else card('Players online').append(el('p', 'dim', 'This game does not report players.'));
    if (data.played) charts.append(timePlayed());
    plot('Processor', data.points.map((p) => [p.at, p.cpu]), 100, '%');
    plot('Memory', data.points.map((p) => [p.at, p.memoryMB / 1024]), Math.max(1, Math.ceil(data.memoryTotalMB / 1024)), ' GB');
    if (data.events) charts.append(happened());
    if (data.starts?.length) plots.push([card('How long it takes to start'), startups]);
    const space = data.sizes?.length ? disk(plots) : [];
    // Charts are drawn at the width they end up with, so their text never scales.
    requestAnimationFrame(() => {
      for (const [node, make] of plots) {
        const width = Math.floor(node.clientWidth - 24);
        if (width > 80) node.append(make(width));
      }
    });
    const key = data.events ? [el('div', 'hy-key', ...Object.keys(KINDS).map((kind) => el('span', '', badge(kind), KINDS[kind][1])))] : [];
    return [tiles, ...key, charts, ...space];
  }

  function draw() {
    const ranges = el('div', 'hy-ranges', ...RANGES.map(([id, label]) => {
      const node = button(`btn btn-ghost${id === range ? ' is-on' : ''}`, label, () => { range = id; load(); });
      node.setAttribute('aria-pressed', String(id === range));
      return node;
    }));
    panel.replaceChildren(el('div', 'card-title', 'History'), ranges, ...body(),
      ...(data && !problem ? [...clearing(), el('small', 'dim', `Read from your PC when you open it. Citadel does not keep a copy.${data.sizes ? ' Sizes are only shown; nothing is deleted.' : ''}`)] : []));
  }

  const OFF = { warn: true, lines: [
    el('b', '', 'Your PC is not connected, so its history cannot be shown.'),
    ' History is kept on the PC, not on Citadel. Turn the PC on and open Server Manager, then try again.'] };

  async function load() {
    const mine = ++asked;
    data = null;
    confirming = false;
    refused = '';
    problem = ctx.online ? null : OFF;
    draw();
    if (problem) return;
    try {
      const res = await RC.apiFetch(`/api/agent/${encodeURIComponent(ctx.machineId)}/usage?gameServer=${encodeURIComponent(ctx.serverId)}&range=${range}`);
      const json = await res.json().catch(() => ({}));
      if (mine !== asked) return;
      if (res.status === 503) problem = OFF;
      else if (!res.ok) problem = { lines: [json.error || `Request failed (${res.status})`] };
      else if (!json.available) problem = { lines: ['History needs a newer Server Manager on this PC.'] };
      else data = json;
    } catch (err) {
      if (mine !== asked) return;
      problem = { lines: [err.message] };
    }
    draw();
  }

  new ResizeObserver(() => {
    const width = panel.clientWidth;
    if (ctx && data && width && Math.abs(width - drawnWidth) > 8) draw();
    drawnWidth = width;
  }).observe(panel);

  window.RC_usage = {
    sync(next) {
      // Docked panels are shown by the dock, so only the page's own flag is set here.
      panel.hidden = !next;
      if (!next) { ctx = null; asked++; return; }
      const same = ctx && ctx.key === next.key && ctx.online === next.online;
      ctx = next;
      if (same) return;
      everyone = false;
      everything = false;
      load();
    },
  };
})();
