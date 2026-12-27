// activity-log.js — the Activity tab beside the console on a server's page.
//
// Two sources in one list, newest first: what people did through Citadel (the
// portal's own record) and what Server Manager did by itself. The second needs a
// Server Manager that keeps such a list; without one the first still shows.
//
// Public API: window.RC_activityLog.sync(context | null), called on every redraw.
// context: { machineId, serverId, words, allowed, deny }

(function () {
  'use strict';

  const panel = document.getElementById('consolePanel');
  if (!panel) return;

  const STALE_MS = 30_000;   // the API allows 300 requests per 15 minutes

  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  }
  function tab(label, activity) {
    const node = el('button', 'al-tab', label);
    node.type = 'button';
    node.addEventListener('click', () => choose(activity));
    return node;
  }

  const consoleTab = tab('Console', false);
  const activityTab = tab('Activity', true);
  const tabs = el('div', 'al-tabs', consoleTab, activityTab);
  const note = el('div', 'al-note dim');
  note.setAttribute('role', 'status');
  const list = el('ol', 'al-list');
  const view = el('div', 'al-view', note, list);
  panel.querySelector('.panel-head').prepend(tabs);
  panel.append(view);

  let ctx = null;
  let showing = false;
  let loadedFor = null;
  let loadedAt = 0;

  function paint() {
    const activity = showing && Boolean(ctx);
    tabs.hidden = !ctx;
    view.hidden = !activity;
    panel.classList.toggle('is-activity', activity);
    consoleTab.setAttribute('aria-pressed', String(!activity));
    activityTab.setAttribute('aria-pressed', String(activity));
    activityTab.classList.toggle('is-locked', Boolean(ctx) && !ctx.allowed);
  }

  function choose(activity) {
    if (activity && !ctx.allowed) return ctx.deny();
    showing = activity;
    paint();
    if (activity) load(true);
  }

  function row({ at, who, what, detail }) {
    const time = el('time', 'dim', new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }));
    time.dateTime = at;
    const line = el('span', '', el('b', '', who), ` ${what}`);
    return el('li', '', time, line, ...(detail ? [el('code', '', detail)] : []));
  }

  async function request(path) {
    const res = await RC.apiFetch(path);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
    return json;
  }

  async function load(force) {
    const mine = ctx;
    const key = `${mine.machineId}/${mine.serverId}`;
    if (!force && key === loadedFor && Date.now() - loadedAt < STALE_MS) return;
    if (key !== loadedFor) { list.replaceChildren(); note.textContent = 'Loading…'; }
    loadedFor = key;
    loadedAt = Date.now();
    const machine = encodeURIComponent(mine.machineId);
    const server = encodeURIComponent(mine.serverId);

    // Citadel's own record is shown as soon as it arrives; the PC may be slow or off.
    let people = [];
    let manager = [];
    const draw = () => {
      const entries = [...people, ...manager].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      list.replaceChildren(...entries.map(row));
      return entries.length;
    };
    const fromPeople = request(`/api/machines/${machine}/activity?gameServer=${server}`).then((data) => {
      people = data.activity.map((a) => ({
        at: a.created_at,
        who: a.username ?? 'Someone',
        what: (mine.words[a.action] ?? a.action.replace(/[._]/g, ' ')) + (a.action.startsWith('server.') ? ' this server' : ''),
        detail: a.command ?? a.reason,
      }));
    });
    const fromManager = request(`/api/agent/${machine}/events?gameServer=${server}`).then((data) => {
      manager = data.events.map((e) => ({ at: e.at, who: 'Server Manager', what: e.message }));
    });

    let problem = '';
    try { await fromPeople; } catch (err) { problem = err.message; loadedAt = 0; }
    if (ctx !== mine && `${ctx?.machineId}/${ctx?.serverId}` !== key) return;
    draw();
    note.textContent = problem || "Asking Server Manager for its own events…";
    let missing = '';
    try { await fromManager; } catch (err) { missing = `Server Manager's own events are not shown. ${err.message}`; }
    if (`${ctx?.machineId}/${ctx?.serverId}` !== key) return;
    const count = draw();
    note.textContent = [problem, missing, !count && !problem ? 'Nothing recorded yet.' : ''].filter(Boolean).join(' ');
  }

  function sync(context) {
    ctx = context || null;
    if (!ctx || !ctx.allowed) showing = false;
    paint();
    if (showing && document.visibilityState !== 'hidden') load(false);
  }

  paint();
  window.RC_activityLog = { sync };
}());
