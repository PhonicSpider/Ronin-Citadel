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
  const save = el('button', 'btn btn-primary', 'Save');
  save.type = 'submit';
  // A PC that can count down takes a list of times; the daily restart is one row.
  let schedules = [];
  const times = el('div', 'up-times');
  const restartField = field('Restart every day at (empty is off)', restartAt);
  const schedPanel = el('div', 'as-fields', times, restartField,
    el('label', 'as-check', afterBoot, el('span', '', 'Start this server after the PC reboots')));
  const list = el('ul', 'up-list');
  const backPanel = el('div', 'as-fields',
    field('Automatic backup every … hours (0 is off)', every),
    field('Backups to keep', keep));
  const saveRow = el('div', 'btn-row', save);
  const schedule = el('form', 'as-fields', schedPanel, backPanel, saveRow);
  // A field on the other tab cannot be pointed at while it is hidden.
  for (const node of [every, keep]) node.addEventListener('invalid', () => showTab('backups'));

  const update = button('btn btn-ghost', 'Update game', () => confirmUpdate());
  const updateNote = el('small', 'dim');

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
  const updatePanel = el('div', 'as-fields', updateNote, el('div', 'btn-row', update), automatic);
  const listPanel = el('div', 'as-fields', el('h3', '', 'Backups'), list);

  const TABS = [['schedule', 'Schedule'], ['backups', 'Backups'], ['update', 'Update']];
  let tab = 'schedule';
  const tabs = el('div', 'up-tabs', ...TABS.map(([id, text]) => button('up-tab', text, () => { showTab(id); say(''); })));
  const body = el('div', 'as-body', tabs, schedule, listPanel, updatePanel);

  // Save is only needed where something is typed rather than saved at once.
  function showTab(id) {
    tab = id;
    TABS.forEach(([name], i) => tabs.children[i]?.setAttribute('aria-pressed', String(name === id)));
    schedule.hidden = id === 'update';
    schedPanel.hidden = id !== 'schedule';
    backPanel.hidden = id !== 'backups';
    listPanel.hidden = id !== 'backups';
    updatePanel.hidden = id !== 'update';
    saveRow.hidden = id === 'schedule' && Boolean(schedules);
    add.hidden = id !== 'schedule' || !schedules;
  }

  // Restoring is confirmed by typing the server's name.
  const typed = input('text', { autocomplete: 'off', spellcheck: false });
  const typedLabel = el('span', '');
  const restoreWhat = el('p', '');
  const restoreGo = el('button', 'btn mm-danger-btn', 'Restore this backup');
  restoreGo.type = 'submit';
  const confirm = el('form', 'as-fields', restoreWhat, el('label', 'as-field', typedLabel, typed),
    el('div', 'btn-row', restoreGo, button('btn btn-ghost', 'Cancel', () => showMain())));

  const close = button('btn btn-ghost', 'Close', () => dialog.close());
  const add = button('btn btn-primary', '+ Add to schedule', () => editTime(-1));
  const foot = el('div', 'btn-row up-foot', close, add);
  // The form for one schedule has the window to itself.
  const editor = el('div', 'up-edit');
  editor.hidden = true;
  const dialog = el('dialog', 'sf-dialog as-dialog', title, notice, body, confirm, editor, foot);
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
    editor.hidden = true;
    title.hidden = false;
    foot.hidden = false;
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
    showTab(tab);
    update.disabled = !data.canUpdate || Boolean(data.busy);
    updateNote.textContent = data.canUpdate
      ? 'Warns players, stops the server, backs up the world, downloads the update and starts it again.'
      : data.updateProblem;
    list.replaceChildren(...(data.backups.length ? data.backups.map(backupRow) : [el('li', 'dim', 'No backups yet.')]));
    say(data.busy ? `This server is ${data.busy}.` : data.failure ?? '', data.busy || data.failure ? 'is-warn' : '');
  }

  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const WHAT = { restart: 'Restart', update: 'Update game', backup: 'Back up', message: 'Message', command: 'Command' };
  const TAG = { ...WHAT, update: 'Update', backup: 'Backup' };
  const isTyped = (what) => what === 'message' || what === 'command';
  const whenText = (s) => (s.repeat === 'daily' ? `Every day at ${s.time}`
    : s.repeat === 'hours' ? (s.every === 1 ? 'Every hour' : `Every ${s.every} hours`)
    : s.repeat === 'once' ? `Once, ${s.date} at ${s.time}`
    : `${s.days.map((d) => DAYS[d]).join(', ')} at ${s.time}`);
  const detailText = (s) => (s.what === 'message' ? `“${s.text}”`
    : s.what === 'command' ? s.text
    : s.what === 'backup' ? 'The server keeps running, so no warning'
    : s.warnings.length ? `Warns players ${s.warnings.join(', ')} min before` : 'No warning');

  // The plain daily restart is kept with the settings; here it is one more row.
  const dailyRestart = () => ({ what: 'restart', repeat: 'daily', time: restartAt.value, warnings: [10, 1] });

  function timeRow(entry, edit, remove) {
    const drop = button('btn btn-ghost', 'Remove', () => {
      if (drop.textContent !== 'Confirm?') { drop.textContent = 'Confirm?'; return; }
      remove();
    });
    return el('li', 'up-row',
      el('span', isTyped(entry.what) ? 'up-tag is-typed' : 'up-tag', TAG[entry.what]),
      el('span', 'up-mid', el('b', '', whenText(entry)), el('small', 'dim', detailText(entry))),
      el('span', 'btn-row', button('btn btn-ghost', 'Edit', edit), drop));
  }

  function drawTimes() {
    times.replaceChildren();
    if (!schedules) return;
    const rows = schedules.map((s, i) => timeRow(s, () => editTime(i),
      () => store(schedules.filter((_, n) => n !== i))));
    if (restartAt.value) {
      rows.unshift(timeRow(dailyRestart(), () => editTime(-1, dailyRestart()), () => store(schedules, '')));
    }
    const clock = ctx.data.clock?.timeZone;
    const typed = ctx.data.typed ? ' Messages and commands run only while the server is running.' : '';
    times.append(
      el('ul', 'up-list', ...(rows.length ? rows : [el('li', 'dim', 'Nothing is scheduled.')])),
      el('small', 'dim', `Times are the PC's clock${clock ? ` (${clock})` : ''}. A time missed while the PC is off is skipped.${typed}`));
  }

  // Saves the list at once, with the settings as last saved, so numbers still
  // being typed on the Backups tab stay unsaved. Answers whether it was saved.
  let storing = false;
  async function store(next, daily = restartAt.value, boot = ctx.data.settings.startAfterBoot) {
    if (storing) return false;
    storing = true;
    const mine = ctx;
    say('Saving…');
    try {
      const saved = await send('/schedule', 'PUT', {
        settings: { ...mine.data.settings, restartAt: daily, startAfterBoot: boot }, schedules: next,
      });
      if (ctx !== mine) return false;
      mine.data.settings = saved.settings ?? { ...mine.data.settings, restartAt: daily, startAfterBoot: boot };
      schedules = [...(saved.schedules ?? next)];   // now with their ids
      restartAt.value = mine.data.settings.restartAt;
      drawTimes();
      say('Schedule saved.');
      return true;
    } catch (err) {
      if (ctx === mine) { afterBoot.checked = mine.data.settings.startAfterBoot; say(err.message, 'is-error'); }
      return false;
    } finally {
      storing = false;
    }
  }
  afterBoot.addEventListener('change', () => { if (schedules) store(schedules, restartAt.value, afterBoot.checked); });

  // A row of buttons where one is chosen.
  function choice(options, value, changed) {
    const node = el('div', 'up-seg');
    let chosen = value;
    const buttons = options.map(([id, text]) => {
      const one = button('up-pick', text, () => { chosen = id; mark(); changed(); });
      return [id, one];
    });
    const mark = () => buttons.forEach(([id, one]) => {
      one.setAttribute('aria-pressed', String(id === chosen));
    });
    node.append(...buttons.map(([, one]) => one));
    mark();
    return { node, get value() { return chosen; }, set value(id) { chosen = id; mark(); },
      offer(id, shown) { buttons.find(([name]) => name === id)[1].hidden = !shown; } };
  }
  const group = (label, control) => el('div', 'as-field', el('span', 'up-label', label), control);

  // The form for one schedule. `index` is -1 for a new one; `from` fills it in.
  function editTime(index, from) {
    const given = from ?? schedules[index]
      ?? { what: 'restart', repeat: 'daily', time: '05:00', warnings: window.RC_countdown.usual() };
    const data = ctx.data;
    // Only what this person and this game can use; an entry's own kind stays.
    const can = {
      message: given.what === 'message' || (Boolean(data.typed) && data.canMessage !== false),
      command: given.what === 'command' || (data.typed === 'all' && data.canCommand !== false),
    };
    const what = choice(Object.entries(WHAT).filter(([id]) => !isTyped(id) || can[id]), given.what, () => shape());
    const repeat = choice([['once', 'Once'], ['daily', 'Every day'], ['weekdays', 'Chosen days'], ['hours', 'Every few hours']],
      given.repeat, () => shape());
    const date = input('date', { value: given.date ?? '' });
    const time = input('time', { value: given.time ?? '05:00' });
    const hours = input('number', { min: 1, max: 24, value: given.every ?? 2 });
    const boxes = DAYS.map((name, d) => input('checkbox', { checked: given.days?.includes(d) ?? false }));
    const days = el('div', 'cd-chips', ...boxes.map((box, d) => el('label', 'as-check', box, el('span', '', DAYS[d]))));
    const dateField = field('Date', date);
    const timeField = field('Time', time);
    const hoursField = field('Hours between (1 to 24)', hours);
    const picker = window.RC_countdown.warnings(given.warnings?.length || isTyped(given.what) ? given.warnings : window.RC_countdown.usual());
    const text = input('text', { maxLength: 200, value: given.text ?? '', autocomplete: 'off', spellcheck: false });
    const textLabel = el('span', 'up-label');
    const count = el('small', 'dim');
    const textField = el('label', 'as-field', el('span', 'up-counted', textLabel, count), text);
    const replyNote = el('small', 'dim', 'The reply is not shown. To shut the server down, use a restart instead.');
    const summary = el('p', 'up-sum');
    const entry = () => ({
      ...(given.id ? { id: given.id } : {}), what: what.value, repeat: repeat.value,
      ...(repeat.value === 'hours' ? { every: hours.valueAsNumber } : { time: time.value }),
      ...(repeat.value === 'once' ? { date: date.value } : {}),
      ...(repeat.value === 'weekdays' ? { days: boxes.flatMap((box, d) => (box.checked ? [d] : [])) } : {}),
      warnings: what.value === 'restart' || what.value === 'update' ? picker.values() : [],
      ...(isTyped(what.value) ? { text: text.value.trim() } : {}),
    });
    function describe() {
      const next = entry();
      count.textContent = `${text.value.length} / 200`;
      const ready = next.repeat === 'hours' ? next.every >= 1 : next.time && (next.repeat !== 'once' || next.date)
        && (next.repeat !== 'weekdays' || next.days.length);
      const often = ready ? whenText(next).replace(/^(Every|Once)/, (w) => w.toLowerCase()) : 'at the times you choose';
      summary.textContent = next.what === 'message' ? `Players see this ${often} while the server is running.`
        : next.what === 'command' ? `Runs ${often} if the server is running.`
          : `${WHAT[next.what]} ${often}.`;
    }
    function shape() {
      const typed = isTyped(what.value);
      repeat.offer('hours', typed);
      if (!typed && repeat.value === 'hours') repeat.value = 'daily';
      days.hidden = repeat.value !== 'weekdays';
      dateField.hidden = repeat.value !== 'once';
      timeField.hidden = repeat.value === 'hours';
      hoursField.hidden = repeat.value !== 'hours';
      picker.node.hidden = what.value !== 'restart' && what.value !== 'update';
      textField.hidden = !typed;
      textLabel.textContent = what.value === 'command' ? 'Console command' : 'Message to players';
      replyNote.hidden = what.value !== 'command';
      describe();
    }
    const done = async () => {
      const next = entry();
      if (next.repeat === 'hours' ? !(Number.isInteger(next.every) && next.every >= 1 && next.every <= 24) : !next.time) {
        return say(next.repeat === 'hours' ? 'Choose from 1 to 24 hours.' : 'Choose a time.', 'is-error');
      }
      if (next.repeat === 'once' && !next.date) return say('Choose a date.', 'is-error');
      if (next.repeat === 'weekdays' && !next.days.length) return say('Choose at least one day.', 'is-error');
      if (isTyped(next.what) && !next.text) return say(next.what === 'command' ? 'Type the command.' : 'Type the message.', 'is-error');
      const list = index < 0 ? [...schedules, next] : schedules.map((s, i) => (i === index ? next : s));
      // The daily restart row, once changed, is an ordinary entry.
      if (await store(list, from ? '' : restartAt.value)) { showMain(); say('Schedule saved.'); }
    };
    editor.replaceChildren(
      el('h2', '', given.id || from ? 'Change a schedule' : 'Add to schedule'),
      el('small', 'dim', ctx.server.name),
      group('What', what.node), group('How often', repeat.node), dateField, days, timeField, hoursField,
      picker.node, textField, replyNote, summary,
      el('div', 'btn-row up-foot', button('btn btn-ghost', 'Back', () => showMain()),
        button('btn btn-primary', 'Save to schedule', done)));
    editor.oninput = describe;
    editor.onchange = describe;
    editor.onkeydown = (e) => {
      if (e.key !== 'Enter' || e.defaultPrevented || e.target.tagName !== 'INPUT') return;
      e.preventDefault();
      done();
    };
    shape();
    say('');
    title.hidden = true;
    body.hidden = true;
    foot.hidden = true;
    editor.hidden = false;
  }

  function backupRow(backup) {
    const restore = button(ctx.canRestore ? 'btn btn-ghost' : 'btn btn-ghost is-locked', 'Restore', () => askRestore(backup));
    return el('li', '', el('span', '', when(backup.created), el('small', 'dim', ` ${backup.reason.replace(/-/g, ' ')}, ${size(backup.sizeBytes)}`)), restore);
  }

  async function load() {
    const mine = ctx;
    showMain();
    body.hidden = true;
    add.hidden = true;
    say('Asking Server Manager…');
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
    tab = 'schedule';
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
    foot.hidden = true;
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
