// countdown.js — restarts and updates that wait while players are warned.
// Server Manager runs every countdown; this asks for one, shows the one that is
// running, and supplies the warning times picker used by the schedule too.
//
// Public API: window.RC_countdown
//   watch(machineId, server, redraw)  keep the server page's countdown fresh
//   supported(server)                 true when that PC can count down
//   banner(server, canAct)            the running countdown, or null
//   ask({ machineId, server, what, canMessage, clock, now, started })
//   warnings(list)                    { node, values(), set(list) }
//   usual(minutes), forget()

(function () {
  'use strict';

  const STALE_MS = 20_000;
  const toast = (message, type) => window.RC_showToast?.(message, type);

  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children.filter(Boolean));
    return node;
  }
  function button(className, label, run, key) {
    const node = el('button', className, label);
    node.type = 'button';
    if (key) node.dataset.key = key;
    node.addEventListener('click', run);
    return node;
  }
  const input = (type, props) => Object.assign(el('input', type === 'radio' ? '' : 'modal-input'), { type, ...props });

  async function request(machineId, rest, body) {
    const res = await RC.apiFetch(`/api/agent/${encodeURIComponent(machineId)}/countdown${rest}`,
      body ? { method: 'POST', body: JSON.stringify(body) } : undefined);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
    return json;
  }

  // ── The PC's clock ────────────────────────────────────────────────────────
  const offsetOf = (clock) => clock?.offsetMinutes ?? -new Date().getTimezoneOffset();
  const pcTime = (iso, clock) => new Date(Date.parse(iso) + offsetOf(clock) * 60_000).toISOString().slice(11, 16);

  // The next moment the PC's clock reads `time`, within a day.
  function nextAt(time, clock) {
    const [hours, minutes] = time.split(':').map(Number);
    const offset = offsetOf(clock) * 60_000;
    const day = new Date(Date.now() + offset);
    let at = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hours, minutes) - offset;
    if (at <= Date.now()) at += 24 * 3600_000;
    return new Date(at).toISOString();
  }

  // ── Warning times ─────────────────────────────────────────────────────────
  const usual = (length = 1440) => (length > 5 ? [30, 10, 5, 1] : [5, 1]).filter((n) => n <= length);

  function warnings(start) {
    let list = [...start];
    let touched = false;
    const chips = el('div', 'cd-chips');
    const more = input('number', { min: 1, max: 1440, placeholder: 'min' });
    more.setAttribute('aria-label', 'Minutes before');
    const add = () => {
      const n = more.valueAsNumber;
      if (!Number.isInteger(n) || n < 1 || n > 1440 || list.length >= 10) return;
      touched = true;
      list = [...new Set([...list, n])].sort((a, b) => b - a);
      more.value = '';
      draw();
    };
    // Enter adds the time; it must not submit the form around this.
    more.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    function draw() {
      chips.replaceChildren(...list.map((n) => {
        const chip = button('cd-chip', `${n} min ×`, () => { touched = true; list = list.filter((x) => x !== n); draw(); });
        chip.setAttribute('aria-label', `Remove the ${n} minute warning`);
        return chip;
      }), more, button('cd-chip', '+ Add', add));
    }
    draw();
    return {
      node: el('div', '', el('span', '', 'Warn players this many minutes before:'), chips),
      values: () => [...list],
      // A new countdown length brings the usual times, unless they were changed by hand.
      set: (next) => { if (!touched) { list = [...next]; draw(); } },
    };
  }

  // ── The running countdown ─────────────────────────────────────────────────
  let seen = null;   // { key, at, data, redraw, machineId, server }
  const keyOf = (server) => server.id;

  async function read(entry) {
    entry.at = Date.now();
    let data;
    try {
      data = await request(entry.machineId, `?gameServer=${encodeURIComponent(entry.server.rsm_id)}`);
    } catch {
      return; // the page already says when the PC cannot be reached
    }
    if (seen !== entry) return;
    const changed = JSON.stringify(data) !== JSON.stringify(entry.data);
    entry.data = data;
    if (changed) entry.redraw();
  }

  function watch(machineId, server, redraw) {
    if (!server.rsm_id) return;
    if (seen?.key !== keyOf(server)) seen = { key: keyOf(server), at: 0, data: null };
    Object.assign(seen, { redraw, machineId, server });
    if (Date.now() - seen.at >= STALE_MS) read(seen);
  }
  const current = (server) => (seen?.key === keyOf(server) ? seen.data : null);
  const supported = (server) => current(server)?.supported === true;
  const refresh = () => { if (seen) read(seen); };

  function left(ends) {
    const seconds = Math.max(0, Math.round((Date.parse(ends) - Date.now()) / 1000));
    const h = Math.floor(seconds / 3600);
    const m = Math.floor(seconds / 60) % 60;
    const s = String(seconds % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
  }

  let delayBy = 5;   // kept through redraws
  function banner(server, canAct) {
    const data = current(server);
    const running = data?.countdown;
    if (!running) return null;
    const noun = running.what === 'update' ? 'update' : 'restart';
    const clockText = el('strong', 'cd-left', left(running.ends));
    clockText.dataset.ends = running.ends;
    const send = async (rest, body, done) => {
      try {
        await request(seen.machineId, rest, { gameServer: server.rsm_id, ...body });
        toast(done, 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
      refresh();
    };
    const minutes = input('number', { min: 1, max: 1440, value: delayBy });
    minutes.setAttribute('aria-label', 'Minutes to delay');
    minutes.dataset.key = `delay-min-${server.id}`;
    minutes.addEventListener('input', () => { delayBy = minutes.valueAsNumber || 5; });
    return el('div', 'cd-banner',
      el('p', '', `${server.name} ${noun === 'update' ? 'updates' : 'restarts'} in `, clockText, ` (at ${pcTime(running.ends, data.clock)} on the PC)`),
      el('p', 'dim', `Started ${running.startedBy === 'citadel' ? 'from the website' : 'on the PC'}.${data.canMessage === false ? ' Players cannot be warned in this game.' : ''}`),
      canAct && el('div', 'btn-row cd-actions',
        minutes,
        button('btn btn-ghost', 'Delay', () => send('/delay', { minutes: delayBy }, `Delayed by ${delayBy} min.`), `delay-${server.id}`),
        button('btn btn-ghost', `Cancel ${noun}`, () => send('/cancel', {}, `The ${noun} was cancelled.`), `cancel-${server.id}`)));
  }

  setInterval(() => {
    for (const node of document.querySelectorAll('.cd-left[data-ends]')) {
      node.textContent = left(node.dataset.ends);
      if (node.textContent === '0:00') refresh();
    }
  }, 1000);

  // ── Asking for one ────────────────────────────────────────────────────────
  const dialog = el('dialog', 'sf-dialog as-dialog cd-dialog');
  document.body.append(dialog);

  // `now` does it at once, the way the buttons did before; `started` follows a
  // countdown that was accepted.
  function ask({ machineId, server, what, canMessage, clock, now, started }) {
    const noun = what === 'update' ? 'update' : 'restart';
    const verb = what === 'update' ? 'Update' : 'Restart';
    const info = current(server);
    canMessage ??= info?.canMessage;
    clock ??= info?.clock;

    const radio = (value, checked) => input('radio', { name: 'cd-when', value, checked });
    const atNow = radio('now', false);
    const inMinutes = radio('in', true);
    const atTime = radio('at', false);
    const minutes = input('number', { min: 1, max: 1440, value: 5 });
    minutes.setAttribute('aria-label', 'Minutes');
    const time = input('time', {});
    time.setAttribute('aria-label', 'Time on the PC');
    const picker = warnings(usual(5));
    const notice = el('div', 'sf-notice');
    notice.setAttribute('role', 'status');
    const go = el('button', 'btn btn-primary', 'Start countdown');
    go.type = 'submit';

    const update = () => {
      go.textContent = atNow.checked ? `${verb} now` : 'Start countdown';
      picker.node.hidden = atNow.checked;
      picker.set(usual(atTime.checked ? 1440 : minutes.valueAsNumber || 5));
    };
    for (const node of [atNow, inMinutes, atTime, minutes]) node.addEventListener('input', update);
    minutes.addEventListener('focus', () => { inMinutes.checked = true; update(); });
    time.addEventListener('focus', () => { atTime.checked = true; update(); });

    const form = el('form', 'as-fields',
      el('label', 'as-check', atNow, el('span', '', 'Now (players get no warning)')),
      el('label', 'as-check', inMinutes, el('span', '', 'In'), minutes, el('span', '', 'minutes')),
      el('label', 'as-check', atTime, el('span', '', 'At'), time, el('span', '', 'on the PC, within 24 hours')),
      canMessage === false && el('p', 'cd-warning', 'Players cannot be warned in this game. Tell them another way. Discord is still told if alerts are on.'),
      picker.node, notice,
      el('div', 'btn-row', go, button('btn btn-ghost', 'Cancel', () => dialog.close())));

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (atNow.checked) { dialog.close(); return now(); }
      const body = { gameServer: server.rsm_id, what };
      if (atTime.checked) {
        if (!time.value) { notice.textContent = 'Choose a time.'; notice.className = 'sf-notice is-error'; return; }
        body.at = nextAt(time.value, clock);
        body.warnings = picker.values();
      } else {
        body.minutes = minutes.valueAsNumber;
        body.warnings = picker.values().filter((n) => n <= body.minutes);
      }
      go.disabled = true;
      try {
        await request(machineId, '', body);
        dialog.close();
        toast(`Countdown started: ${server.name} will ${noun}.`, 'success');
        refresh();
        started?.();
      } catch (err) {
        go.disabled = false;
        notice.textContent = err.message;
        notice.className = 'sf-notice is-error';
      }
    });

    dialog.replaceChildren(el('h2', '', `${verb} ${server.name}`), form);
    dialog.setAttribute('aria-label', `${verb} ${server.name}`);
    update();
    dialog.showModal();
  }

  function forget() {
    seen = null;
    if (dialog.open) dialog.close();
  }

  window.RC_countdown = { watch, supported, banner, ask, warnings, usual, forget };
}());
