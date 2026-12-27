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
  const schedule = el('form', 'as-fields',
    field('Automatic backup every … hours (0 is off)', every),
    field('Backups to keep', keep),
    field('Restart every day at (empty is off)', restartAt),
    el('label', 'as-check', afterBoot, el('span', '', 'Start this server after the PC reboots')),
    el('div', 'btn-row', save));

  const update = button('btn btn-ghost', 'Update game', () => confirmUpdate());
  const updateNote = el('small', 'dim');
  const list = el('ul', 'up-list');
  const body = el('div', 'as-body', el('h3', '', 'Schedule'), schedule,
    el('h3', '', 'Game update'), updateNote, el('div', 'btn-row', update),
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

  function show(data) {
    every.value = data.settings.backupEveryHours;
    keep.value = data.settings.keep;
    restartAt.value = data.settings.restartAt;
    afterBoot.checked = data.settings.startAfterBoot;
    update.disabled = !data.canUpdate || Boolean(data.busy);
    updateNote.textContent = data.canUpdate
      ? 'Warns players, stops the server, backs up the world, downloads the update and starts it again.'
      : data.updateProblem;
    list.replaceChildren(...(data.backups.length ? data.backups.map(backupRow) : [el('li', 'dim', 'No backups yet.')]));
    say(data.busy ? `This server is ${data.busy}.` : data.failure ?? '', data.busy || data.failure ? 'is-warn' : '');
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
      await send('/schedule', 'PUT', { settings: {
        backupEveryHours: every.valueAsNumber, keep: keep.valueAsNumber,
        restartAt: restartAt.value, startAfterBoot: afterBoot.checked,
      } });
      if (ctx === mine) say('Schedule saved.');
    } catch (err) {
      if (ctx === mine) say(err.message, 'is-error');
    } finally {
      save.disabled = false;
    }
  });

  async function confirmUpdate() {
    if (update.textContent !== 'Confirm update?') { update.textContent = 'Confirm update?'; return; }
    update.textContent = 'Update game';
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
