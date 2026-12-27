// settings-files.js — edits a game server's settings files through the portal.
//
// The portal names a server and a file number; Server Manager decides which files
// those are, hides passwords as [hidden] and keeps a backup before saving. The
// editor is its own dialog, so the dashboard's redraws never touch what is typed.
// File contents go into a textarea only, never into the page as HTML.
//
// Public API: window.RC_settingsFiles.open(machine, server)

(function () {
  'use strict';

  const MAX_BYTES = 256 * 1024;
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

  const title = el('h2', '', 'Settings files');
  const picker = el('select', 'modal-input');
  picker.setAttribute('aria-label', 'Settings file');
  const notice = el('div', 'sf-notice');
  notice.setAttribute('role', 'status');
  const area = el('textarea', 'sf-text');
  area.spellcheck = false;
  area.wrap = 'off';
  area.setAttribute('autocapitalize', 'off');
  area.setAttribute('aria-label', 'File contents');
  const hint = el('div', 'dim', 'Passwords and keys show as [hidden]. Leave that word in place to keep the saved value, or type over it to set a new one. A backup is kept before every save.');
  const save = button('btn btn-primary', 'Save', () => doSave());
  const restart = button('btn btn-ghost', 'Restart server now', () => doRestart());
  const close = button('btn btn-ghost', 'Close', () => tryClose());
  const dialog = el('dialog', 'sf-dialog', title, picker, notice, area, hint, el('div', 'btn-row', save, restart, close));
  dialog.setAttribute('aria-label', 'Settings files');
  document.body.append(dialog);

  // What is open: the machine and server, the file as last read, and whether a
  // second click on Close or a file change may throw edits away.
  let ctx = null;

  const dirty = () => Boolean(ctx?.file) && area.value !== ctx.file.shown;
  const base = () => `/api/agent/${encodeURIComponent(ctx.machine.id)}/config`;
  const query = () => `?gameServer=${encodeURIComponent(ctx.server.rsm_id)}`;

  async function request(path, options) {
    const res = await RC.apiFetch(path, options);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || (res.status === 413 ? 'The file is too large.' : `Request failed (${res.status})`));
    return json;
  }

  function say(text, tone) {
    notice.textContent = text;
    notice.className = tone ? `sf-notice ${tone}` : 'sf-notice';
  }

  function update() {
    save.disabled = !dirty() || ctx.busy;
    close.textContent = ctx?.discard ? 'Discard changes?' : 'Close';
  }

  const runningNote = (running) => (running
    ? ['This server is running. Changes take effect after a restart, and some games write their settings back when they stop, which would undo yours.', 'is-warn']
    : ['', '']);

  async function open(machine, server) {
    ctx = { machine, server, file: null, busy: false, discard: false, index: null };
    const mine = ctx;
    title.textContent = `Settings files: ${server.name}`;
    picker.replaceChildren();
    picker.hidden = true;
    area.value = '';
    area.disabled = true;
    restart.hidden = true;
    say('Asking Server Manager…');
    update();
    if (!dialog.open) dialog.showModal();
    try {
      const data = await request(base() + query());
      if (ctx !== mine) return;
      const files = (data.files ?? []).filter(f => f.exists);
      if (!files.length) return say('Server Manager has no settings file to show for this server. If it has never been started, start it once so the game creates them.');
      picker.replaceChildren(...files.map(f => new Option(f.label, String(f.index))));
      picker.hidden = false;
      await load(files[0].index);
    } catch (err) {
      if (ctx === mine) say(err.message, 'is-error');
    }
  }

  // Reads one file. `after` is the message to show once it is on screen.
  async function load(index, after) {
    const mine = ctx;
    mine.file = null;
    mine.index = index;
    mine.discard = false;
    area.value = '';
    area.disabled = true;
    say('Opening…');
    update();
    try {
      const data = await request(`${base()}/${index}${query()}`);
      if (ctx !== mine || mine.index !== index) return;
      const content = String(data.content ?? '');
      area.value = content;
      // A textarea turns Windows line endings into single ones; put them back on save.
      mine.file = { version: data.version, shown: area.value, crlf: content.includes('\r\n') };
      area.disabled = false;
      const [warning, tone] = runningNote(data.running);
      say([after, warning].filter(Boolean).join(' '), tone);
      restart.hidden = !(after && data.running);
    } catch (err) {
      if (ctx === mine) say(after ? `${after} Could not reopen it: ${err.message}` : err.message, 'is-error');
    }
    update();
  }

  async function doSave() {
    const mine = ctx;
    if (!mine.file || mine.busy) return;
    const content = mine.file.crlf ? area.value.replace(/\n/g, '\r\n') : area.value;
    if (new TextEncoder().encode(content).length > MAX_BYTES) return say('The file is over 256 KB, the most that can be saved from here.', 'is-error');
    mine.busy = true;
    area.disabled = true;
    say('Saving…');
    update();
    try {
      await request(`${base()}/${mine.index}`, {
        method: 'PUT',
        body: JSON.stringify({ gameServer: mine.server.rsm_id, content, version: mine.file.version }),
      });
      if (ctx !== mine) return;
      // Read it back: the next save needs the new version, and passwords hidden again.
      await load(mine.index, 'Saved. The old file was backed up.');
    } catch (err) {
      if (ctx !== mine) return;
      area.disabled = false;   // what was typed stays, to try again
      say(err.message, 'is-error');
    } finally {
      mine.busy = false;
      if (ctx === mine) update();
    }
  }

  async function doRestart() {
    if (restart.textContent !== 'Confirm restart?') { restart.textContent = 'Confirm restart?'; return; }
    restart.textContent = 'Restart server now';
    restart.hidden = true;
    try {
      await request(`/api/agent/${encodeURIComponent(ctx.machine.id)}/command`,
        { method: 'POST', body: JSON.stringify({ action: 'restart', gameServer: ctx.server.rsm_id }) });
      toast(`Restart sent to ${ctx.server.name}.`, 'success');
    } catch (err) {
      say(err.message, 'is-error');
    }
  }

  function tryClose() {
    if (dirty() && !ctx.discard) { ctx.discard = true; update(); return; }
    ctx = null;
    area.value = '';   // nothing from the file stays on the page
    dialog.close();
  }

  picker.addEventListener('change', () => {
    if (dirty() && !ctx.discard) {
      picker.value = String(ctx.index);
      ctx.discard = true;
      say('You have unsaved changes. Save them, or choose the file again to discard them.', 'is-warn');
      return update();
    }
    ctx.discard = false;
    load(Number(picker.value));
  });
  area.addEventListener('input', () => {
    ctx.discard = false;
    restart.textContent = 'Restart server now';
    update();
  });
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); tryClose(); });   // Escape
  window.addEventListener('beforeunload', (e) => { if (dirty()) e.preventDefault(); });

  window.RC_settingsFiles = { open };
}());
