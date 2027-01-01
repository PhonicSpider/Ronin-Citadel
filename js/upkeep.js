// upkeep.js — a server's backups and schedule, restore and game update.
// Server Manager does the work and has its own switch for anything that changes
// something; its refusals are shown as they are.
//
// Public API: window.RC_upkeep.open(machine, server, stopped, canRestore)

(function () {
  'use strict';

  const toast = (message, type) => window.RC_showToast?.(message, type);

  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  }
  function button(className, label, run) {
    const node = el('button', className, label);
    node.type = 'button';
    node.addEventListener('click', run);
    return node;
  }
  function input(type, props = {}) {
    return Object.assign(el('input', type === 'checkbox' ? '' : 'modal-input'), { type, ...props });
  }
  const field = (label, control) => el('label', 'as-field', el('span', '', label), control);

  const title = el('h2', '', 'Backups and schedule');
  const notice = el('div', 'sf-notice');
  notice.setAttribute('role', 'status');

  const every = input('number', { min: 0, max: 168, required: true });
  const keep = input('number', { min: 1, max: 100, required: true });
  const restartAt = input('time');
  const afterBoot = input('checkbox');
  const save = el('button', 'btn btn-primary', 'Save schedule');
  save.type = 'submit';
  // A PC that can count down takes a list of times; the daily restart is one row.
  let schedules = [];
  const times = el('div', 'up-times');
  const restartField = field('Restart every day at (empty is off)', restartAt);
  const schedule = el('form', 'as-fields',
    times,
    field('Automatic backup every … hours (0 is off)', every),
    field('Backups to keep', keep),
    restartField,
    el('label', 'as-check', afterBoot, el('span', '', 'Start this server after the PC reboots')),
    el('div', 'btn-row', save));

  const update = button('btn btn-ghost', 'Update game', () => confirmUpdate());
  const updateNote = el('small', 'dim');
  const list = el('ul', 'up-list');

  // What happens when a game update is out. Only a PC that can do it says so.
  const CHOICES = [['off', 'Tell me'], ['empty', 'Update when no one is on'], ['countdown', 'Update after a countdown']];
  const autoMode = el('select', 'modal-input');
  const autoMinutes = input('number', { min: 1, max: 1440, required: true });
  const autoMinutesField = field('Count down (minutes)', autoMinutes);
  const autoNote = el('small', 'dim');
  const autoSave = el('button', 'btn btn-primary', 'Save');
  autoSave.type = 'submit';
  const automatic = el('form', 'as-fields up-auto', field('When a game update is out', autoMode),
    autoMinutesField, autoNote, el('div', 'btn-row', autoSave));
  const body = el('div', 'as-body', el('h3', '', 'Schedule'), schedule,
    el('h3', '', 'Game update'), updateNote, el('div', 'btn-row', update), automatic,
    el('h3', '', 'Backups'), list);

  // Restoring is confirmed by typing the server's name.
  const typed = input('text', { autocomplete: 'off', spellcheck: false });
  const typedLabel = el('span', '');
  const restoreWhat = el('p', '');
  const restoreGo = el('button', 'btn mm-danger-btn', 'Restore this backup');
  restoreGo.type = 'submit';
  const confirm = el('form', 'as-fields', restoreWhat, el('label', 'as-field', typedLabel, typed),
    el('div', 'btn-row', restoreGo, button('btn btn-ghost', 'Cancel', () => showMain())));

  const close = button('btn btn-ghost', 'Close', () => dialog.close());
  const dialog = el('dialog', 'sf-dialog as-dialog', title, notice, body, confirm, el('div', 'btn-row', close));
  dialog.setAttribute('aria-label', 'Backups and schedule');
  document.body.append(dialog);

  let ctx = null;   // { machine, server, stopped, canRestore, chosen }

  function say(text, tone) {
    notice.textContent = text;
    notice.className = tone ? `sf-notice ${tone}` : 'sf-notice';
  }

  async function request(rest, options) {
    const res = await RC.apiFetch(`/api/agent/${encodeURIComponent(ctx.machine.id)}/upkeep${rest}`, options);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
    return json;
  }
  const send = (rest, method, data) => request(rest, { method, body: JSON.stringify({ gameServer: ctx.server.rsm_id, ...data }) });

  function showMain() {
    confirm.hidden = true;
    body.hidden = false;
    say('');
  }

  const size = (bytes) => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
  const when = (iso) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

  function shapeAuto() {
    const mode = autoMode.value;
    autoMinutesField.hidden = mode !== 'countdown';
    autoMinutes.disabled = mode !== 'countdown';   // a hidden field must not block the save
    autoNote.textContent = mode === 'empty'
      ? 'Updates once no one has been on for 5 minutes. A backup is made first. A stopped server is updated right away.'
      : mode === 'countdown' ? 'Players are warned first. You can delay or cancel it. A backup is made first.'
        : 'Nothing updates on its own.';
  }
  autoMode.addEventListener('change', () => { shapeAuto(); say('Not saved yet. Press Save.', 'is-warn'); });

  function showAuto(data) {
    automatic.hidden = !data.autoUpdate;
    if (!data.autoUpdate) return;
    // Server Manager leaves out what a game cannot do; the current choice always shows.
    const offered = CHOICES.filter(([v]) => v === data.autoUpdate || (data.autoUpdateChoices ?? []).includes(v));
    autoMode.replaceChildren(...offered.map(([v, text]) => Object.assign(el('option', '', text), { value: v })));
    autoMode.value = data.autoUpdate;
    autoMinutes.value = data.autoUpdateMinutes ?? 15;
    shapeAuto();
  }

  function show(data) {
    showAuto(data);
    every.value = data.settings.backupEveryHours;
    keep.value = data.settings.keep;
    restartAt.value = data.settings.restartAt;
    afterBoot.checked = data.settings.startAfterBoot;
    ctx.data = data;
    schedules = data.supportsSchedules ? [...(data.schedules ?? [])] : null;
    restartField.hidden = Boolean(schedules);
    drawTimes();
    update.disabled = !data.canUpdate || Boolean(data.busy);
    updateNote.textContent = data.canUpdate
      ? 'Warns players, stops the server, backs up the world, downloads the update and starts it again.'
      : data.updateProblem;
    list.replaceChildren(...(data.backups.length ? data.backups.map(backupRow) : [el('li', 'dim', 'No backups yet.')]));
    say(data.busy ? `This server is ${data.busy}.` : data.failure ?? '', data.busy || data.failure ? 'is-warn' : '');
  }

  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const WHAT = { restart: 'Restart', update: 'Update game', backup: 'Back up' };
  const whenText = (s) => (s.repeat === 'daily' ? `Every day at ${s.time}`
    : s.repeat === 'once' ? `Once, ${s.date} at ${s.time}`
    : `${s.days.map((d) => DAYS[d]).join(', ')} at ${s.time}`);
  const warnText = (s) => (s.what === 'backup' ? 'The server keeps running, so no warning'
    : s.warnings.length ? `Warns ${s.warnings.join(', ')} min before` : 'No warning');
  const unsaved = () => say('Not saved yet. Press Save schedule.', 'is-warn');

  function timeRow(title, detail, edit, remove) {
    return el('li', '', el('span', '', title, el('small', 'dim', ` ${detail}`)),
      el('span', 'btn-row', button('btn btn-ghost', 'Edit', edit), button('btn btn-ghost', 'Remove', remove)));
  }

  function drawTimes() {
    times.replaceChildren();
    if (!schedules) return;
    const rows = schedules.map((s, i) => timeRow(WHAT[s.what], `${whenText(s)}. ${warnText(s)}`,
      () => editTime(i), () => { schedules.splice(i, 1); drawTimes(); unsaved(); }));
    if (restartAt.value) {
      rows.unshift(timeRow('Restart', `Every day at ${restartAt.value}. Warns 10, 1 min before`,
        () => { restartField.hidden = false; restartAt.focus(); },
        () => { restartAt.value = ''; restartField.hidden = true; drawTimes(); unsaved(); }));
    }
    const clock = ctx.data.clock?.timeZone;
    times.append(
      el('ul', 'up-list', ...(rows.length ? rows : [el('li', 'dim', 'Nothing is scheduled.')])),
      el('small', 'dim', `Times are the PC's clock${clock ? ` (${clock})` : ''}. A time missed while the PC is off is skipped.`),
      el('div', 'btn-row', button('btn btn-ghost', '+ Add to schedule', () => editTime(-1))));
  }

  // The form for one schedule. `index` is -1 for a new one.
  function editTime(index) {
    const given = schedules[index] ?? { what: 'restart', repeat: 'daily', time: '05:00', warnings: window.RC_countdown.usual() };
    const select = (options, value) => {
      const node = el('select', 'modal-input', ...options.map(([v, text]) => Object.assign(el('option', '', text), { value: v })));
      node.value = value;
      return node;
    };
    const what = select(Object.entries(WHAT), given.what);
    const repeat = select([['once', 'Once'], ['daily', 'Every day'], ['weekdays', 'Chosen days']], given.repeat);
    const date = input('date', { value: given.date ?? '' });
    const time = input('time', { value: given.time, required: true });
    const boxes = DAYS.map((name, d) => input('checkbox', { checked: given.days?.includes(d) ?? false }));
    const days = el('div', 'cd-chips', ...boxes.map((box, d) => el('label', 'as-check', box, el('span', '', DAYS[d]))));
    const dateField = field('Date', date);
    const picker = window.RC_countdown.warnings(given.warnings);
    const shape = () => {
      days.hidden = repeat.value !== 'weekdays';
      dateField.hidden = repeat.value !== 'once';
      picker.node.hidden = what.value === 'backup';
    };
    what.addEventListener('change', shape);
    repeat.addEventListener('change', shape);
    shape();
    const done = () => {
      const chosen = boxes.flatMap((box, d) => (box.checked ? [d] : []));
      if (!time.value) return say('Choose a time.', 'is-error');
      if (repeat.value === 'once' && !date.value) return say('Choose a date.', 'is-error');
      if (repeat.value === 'weekdays' && !chosen.length) return say('Choose at least one day.', 'is-error');
      const next = {
        ...(given.id ? { id: given.id } : {}), what: what.value, repeat: repeat.value, time: time.value,
        ...(repeat.value === 'once' ? { date: date.value } : {}),
        ...(repeat.value === 'weekdays' ? { days: chosen } : {}),
        warnings: what.value === 'backup' ? [] : picker.values(),
      };
      if (index < 0) schedules.push(next); else schedules[index] = next;
      drawTimes();
      unsaved();
    };
    const editor = el('div', 'up-edit', field('What', what), field('How often', repeat), dateField, days,
      field('Time', time), picker.node,
      el('div', 'btn-row', button('btn btn-primary', index < 0 ? 'Add' : 'Done', done), button('btn btn-ghost', 'Back', () => { drawTimes(); say(''); })));
    // Enter adds this entry; on its own it would save the schedule without it.
    editor.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.defaultPrevented || e.target.tagName !== 'INPUT') return;
      e.preventDefault();
      done();
    });
    times.replaceChildren(editor);
  }

  function backupRow(backup) {
    const restore = button(ctx.canRestore ? 'btn btn-ghost' : 'btn btn-ghost is-locked', 'Restore', () => askRestore(backup));
    return el('li', '', el('span', '', when(backup.created), el('small', 'dim', ` ${backup.reason.replace(/-/g, ' ')}, ${size(backup.sizeBytes)}`)), restore);
  }

  async function load() {
    const mine = ctx;
    say('Asking Server Manager…');
    body.hidden = true;
    confirm.hidden = true;
    try {
      const data = await request(`?gameServer=${encodeURIComponent(mine.server.rsm_id)}`);
      if (ctx !== mine) return;
      body.hidden = false;
      show(data);
    } catch (err) {
      if (ctx === mine) say(err.message, 'is-error');
    }
  }

  function open(machine, server, stopped, canRestore) {
    ctx = { machine, server, stopped, canRestore, chosen: null };
    title.textContent = `Backups and schedule: ${server.name}`;
    update.textContent = 'Update game';
    dialog.showModal();
    load();
  }

  schedule.addEventListener('submit', async (event) => {
    event.preventDefault();
    const mine = ctx;
    save.disabled = true;
    say('Saving…');
    try {
      const saved = await send('/schedule', 'PUT', { settings: {
        backupEveryHours: every.valueAsNumber, keep: keep.valueAsNumber,
        restartAt: restartAt.value, startAfterBoot: afterBoot.checked,
      }, ...(schedules ? { schedules } : {}) });
      if (ctx === mine) {
        if (saved.settings) mine.data.settings = saved.settings;
        if (schedules && saved.schedules) schedules = [...saved.schedules];   // now with their ids
        restartField.hidden = Boolean(schedules);
        drawTimes();
        say('Schedule saved.');
      }
    } catch (err) {
      if (ctx === mine) say(err.message, 'is-error');
    } finally {
      save.disabled = false;
    }
  });

  // Sends the settings as last saved, so half-typed schedule changes stay unsaved.
  automatic.addEventListener('submit', async (event) => {
    event.preventDefault();
    const mine = ctx;
    autoSave.disabled = true;
    say('Saving…');
    // Sent with every choice: Server Manager goes back to 15 when it is left out.
    // An unusable number is only sent when it matters, so the refusal is shown.
    // (checkValidity() cannot tell here: it passes anything in a disabled field.)
    const minutes = autoMinutes.valueAsNumber;
    const usable = Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440;
    try {
      await send('/schedule', 'PUT', {
        settings: mine.data.settings, autoUpdate: autoMode.value,
        ...(autoMode.value === 'countdown' || usable ? { autoUpdateMinutes: minutes } : {}),
      });
      if (ctx === mine) say('Saved.');
    } catch (err) {
      if (ctx === mine) say(err.message, 'is-error');
    } finally {
      autoSave.disabled = false;
    }
  });

  async function confirmUpdate() {
    if (schedules) {
      const mine = ctx;
      return window.RC_countdown.ask({
        machineId: mine.machine.id, server: mine.server, what: 'update',
        canMessage: mine.data.canMessage, clock: mine.data.clock,
        now: () => updateNow(), started: () => { if (ctx === mine) dialog.close(); },
      });
    }
    if (update.textContent !== 'Confirm update?') { update.textContent = 'Confirm update?'; return; }
    update.textContent = 'Update game';
    updateNow();
  }

  async function updateNow() {
    update.disabled = true;
    const mine = ctx;
    try {
      await send('/update', 'POST');
      if (ctx === mine) say('The update has started. The Activity tab says how it went.');
    } catch (err) {
      if (ctx !== mine) return;
      update.disabled = false;
      say(err.message, 'is-error');
    }
  }

  function askRestore(backup) {
    if (!ctx.canRestore) return say('Only the owner can restore a backup.', 'is-warn');
    if (!ctx.stopped) return say('Stop the server first, then restore.', 'is-warn');
    ctx.chosen = backup;
    restoreWhat.textContent = `The world goes back to how it was on ${when(backup.created)}. Anything since then is replaced; Server Manager keeps a copy of the current world first.`;
    typedLabel.textContent = `Type ${ctx.server.name} to confirm`;
    typed.value = '';
    restoreGo.disabled = true;
    body.hidden = true;
    confirm.hidden = false;
    say('');
    typed.focus();
  }
  typed.addEventListener('input', () => { restoreGo.disabled = typed.value !== ctx?.server.name; });

  confirm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const mine = ctx;
    if (restoreGo.disabled) return;
    restoreGo.disabled = true;
    say('Restoring… this can take a few minutes.');
    try {
      const data = await send('/restore', 'POST', { backup: mine.chosen.name, confirmName: typed.value });
      toast(data.pending ? 'Still restoring. The Activity tab says how it went.' : `${mine.server.name} was restored.`, 'success');
      if (ctx === mine) dialog.close();
    } catch (err) {
      if (ctx !== mine) return;
      restoreGo.disabled = false;
      say(err.message, 'is-error');
    }
  });

  dialog.addEventListener('close', () => { ctx = null; });

  window.RC_upkeep = { open };
}());
