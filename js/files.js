// files.js — one game server's folder: look, download, upload, make a folder,
// rename and delete.
//
// The portal names a server and a path inside its folder. Server Manager decides
// what can be reached and what may be sent, and its own switch is off by default.
// Names come from another PC, so they only ever go into the page as text.
//
// Public API: window.RC_files.open(machine, server, canManage)

(function () {
  'use strict';

  const MAX_BYTES = 100_000_000;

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

  const title = el('h2', '', 'Files');
  const about = el('p', 'dim', 'Only this server’s folder. Deleted and replaced files go to the Recycle Bin on the PC.');
  const crumbs = el('nav', 'fm-crumbs');
  crumbs.setAttribute('aria-label', 'Folder');
  const newFolder = button('btn btn-ghost', 'New folder', () => { state.adding = true; state.renaming = null; state.confirm = null; draw(); });
  const upload = button('btn btn-primary', 'Upload file', () => picker.click());
  const picker = el('input');
  picker.type = 'file';
  picker.hidden = true;
  const table = el('div', 'fm-list');
  const more = button('btn btn-ghost', 'Show more', () => load(state.entries.length));
  const note = el('p', 'dim', 'Up to 100 MB a file. Passwords in text files show as [hidden].');
  const progressText = el('div');
  const bar = el('progress', 'fm-progress');
  bar.max = 1;
  const cancel = button('fm-link', 'Cancel', () => state.request?.abort());
  const progress = el('div', 'fm-box', progressText, bar, cancel);
  const message = el('div', 'fm-box');
  message.setAttribute('role', 'status');
  const replaceText = el('span');
  const replaceBox = el('div', 'fm-box', replaceText, el('div', 'btn-row',
    button('btn btn-primary', 'Replace', () => send(state.pending, true)),
    button('btn btn-ghost', 'Keep the old one', () => { state.pending = null; draw(); })));
  const close = button('btn btn-ghost', 'Close', () => tryClose());
  const dialog = el('dialog', 'sf-dialog fm-dialog', title, about,
    el('div', 'fm-top', crumbs, el('div', 'btn-row', newFolder, upload)), picker,
    el('div', 'fm-scroll', table, more), note, progress, replaceBox, message, el('div', 'btn-row', close));
  dialog.setAttribute('aria-label', 'Server files');
  document.body.append(dialog);

  // What is open. A new object for each server, so a late answer is ignored.
  let state = null;

  const base = (action = '') => `/api/agent/${encodeURIComponent(state.machine.id)}/files${action}`;
  const query = (extra) => `?${new URLSearchParams({ gameServer: state.server.rsm_id, ...extra })}`;
  const join = (name) => (state.path ? `${state.path}/${name}` : name);
  const waiting = () => Boolean(state?.request) || Boolean(state?.downloading);

  const failure = async (res) => {
    const json = await res.json().catch(() => ({}));
    return json.error || `Request failed (${res.status})`;
  };

  function say(text, isError) {
    state.message = text;
    state.isError = Boolean(isError);
    draw();
  }

  function size(bytes) {
    if (bytes === null) return '';
    if (bytes < 1000) return `${bytes} B`;
    if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`;
    return `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`;
  }

  function when(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86_400_000);
    const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (days === 0) return `Today ${time}`;
    if (days === 1) return `Yesterday ${time}`;
    return date.toLocaleDateString([], { day: 'numeric', month: 'short', ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
  }

  // A name typed in place of a row, or for a new folder.
  function nameForm(value, label, run) {
    const input = el('input', 'modal-input');
    input.value = value;
    input.maxLength = 255;
    input.setAttribute('aria-label', label);
    const form = el('form', 'fm-row fm-name-form', input,
      el('button', 'btn btn-primary', 'Save'),
      button('btn btn-ghost', 'Cancel', () => { state.adding = false; state.renaming = null; draw(); }));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (name && name !== value) run(name);
    });
    queueMicrotask(() => input.focus());
    return form;
  }

  function row(entry) {
    if (state.renaming === entry.name) {
      return nameForm(entry.name, `New name for ${entry.name}`,
        (name) => change('/rename', { path: join(entry.name), name }));
    }
    const name = entry.folder
      ? button('fm-link fm-name', `📁 ${entry.name}`, () => enter(join(entry.name)))
      : el('span', 'fm-name', `📄 ${entry.name}`);
    const actions = el('span', 'fm-actions');
    if (!entry.folder) actions.append(button('fm-link', 'Download', () => download(entry)));
    if (state.canManage) {
      actions.append(
        button('fm-link', 'Rename', () => { state.renaming = entry.name; state.adding = false; state.confirm = null; draw(); }),
        button('fm-link', state.confirm === entry.name ? 'Confirm delete?' : 'Delete', () => {
          if (state.confirm !== entry.name) { state.confirm = entry.name; return draw(); }
          state.confirm = null;
          change('/delete', { path: join(entry.name) });
        }));
    }
    return el('div', 'fm-row', name, el('span', 'fm-size', entry.folder ? '' : size(entry.size)),
      el('span', 'fm-when', when(entry.modified)), actions);
  }

  function draw() {
    const parts = state.path ? state.path.split('/') : [];
    crumbs.replaceChildren(button('fm-link', state.server.name, () => enter('')),
      ...parts.flatMap((part, i) => [' / ', button('fm-link', part, () => enter(parts.slice(0, i + 1).join('/')))]));
    const rows = [];
    if (state.adding) rows.push(nameForm('', 'Name of the new folder', (name) => change('/folder', { path: join(name) })));
    rows.push(...state.entries.map(row));
    if (!rows.length && state.loaded) rows.push(el('p', 'dim', 'This folder is empty.'));
    table.replaceChildren(
      el('div', 'fm-row fm-head', el('span', 'fm-name', 'Name'), el('span', 'fm-size', 'Size'), el('span', 'fm-when', 'Changed'), el('span', 'fm-actions')),
      ...rows);
    more.hidden = state.entries.length >= state.total;
    newFolder.hidden = upload.hidden = !state.canManage;
    newFolder.disabled = !state.loaded;
    upload.disabled = !state.loaded || waiting();
    progress.hidden = !state.progress;
    if (state.progress) {
      progressText.textContent = state.progress.text;
      bar.value = state.progress.part ?? 0;
      if (state.progress.part === null) bar.removeAttribute('value');
    }
    cancel.hidden = !state.request;
    replaceBox.hidden = !state.pending;
    if (state.pending) replaceText.textContent = `${state.pending.name} is already here. Replace it? The old one goes to the Recycle Bin.`;
    message.hidden = !state.message;
    message.textContent = state.message;
    message.className = state.isError ? 'fm-box is-error' : 'fm-box';
  }

  async function load(offset = 0) {
    const mine = state;
    const path = mine.path;
    const res = await RC.apiFetch(base() + query({ path, offset }));
    if (state !== mine || mine.path !== path) return;
    if (!res.ok) return say(await failure(res), true);
    const data = await res.json();
    if (state !== mine || mine.path !== path) return;
    mine.entries = offset ? [...mine.entries, ...data.entries] : data.entries;
    mine.total = data.total;
    mine.loaded = true;
    draw();
  }

  function enter(path) {
    Object.assign(state, { path, entries: [], total: 0, loaded: false, adding: false, renaming: null, confirm: null, pending: null, message: '' });
    draw();
    load();
  }

  async function change(action, body) {
    const mine = state;
    mine.message = '';
    const res = await RC.apiFetch(base(action), { method: 'POST', body: JSON.stringify({ gameServer: mine.server.rsm_id, ...body }) });
    if (state !== mine) return;
    mine.adding = false;
    mine.renaming = null;
    if (!res.ok) return say(await failure(res), true);
    await load();
  }

  async function download(entry) {
    const mine = state;
    if (waiting()) return say('Wait for the transfer that is running to finish.', true);
    if (entry.size > MAX_BYTES) return say(`${entry.name} is over 100 MB, the most that can be moved from here.`, true);
    mine.downloading = true;
    mine.message = '';
    mine.progress = { text: `Downloading ${entry.name}, ${size(entry.size)}`, part: null };
    draw();
    try {
      const res = await RC.apiFetch(base('/download') + query({ path: join(entry.name) }));
      if (!res.ok) throw new Error(await failure(res));
      const url = URL.createObjectURL(await res.blob());
      const link = el('a');
      link.href = url;
      link.download = entry.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      if (state === mine) { mine.message = err.message === 'Failed to fetch' ? 'The download stopped part way.' : err.message; mine.isError = true; }
    }
    mine.downloading = false;
    mine.progress = null;
    if (state === mine) draw();
  }

  // XMLHttpRequest, because it says how much has been sent.
  async function send(file, replace) {
    const mine = state;
    const path = join(file.name);
    mine.pending = null;
    mine.confirm = null;
    mine.message = '';
    if (waiting()) return say('Wait for the transfer that is running to finish.', true);
    // Listing first also renews the sign-in if it has run out.
    await load();
    if (state !== mine) return;
    if (!replace && mine.entries.some((e) => !e.folder && e.name.toLowerCase() === file.name.toLowerCase())) {
      mine.pending = file;
      return draw();
    }
    const request = new XMLHttpRequest();
    const done = (text, isError) => {
      mine.request = null;
      mine.progress = null;
      if (state !== mine) return;
      mine.message = text;
      mine.isError = isError;
      load();
      draw();
    };
    request.open('POST', `${RC.API_BASE}${base('/upload')}${query({ path, replace: replace ? '1' : '0' })}`);
    request.setRequestHeader('Authorization', `Bearer ${RC.getToken()}`);
    request.setRequestHeader('Content-Type', 'application/octet-stream');
    request.upload.addEventListener('progress', (e) => {
      if (state !== mine || !e.lengthComputable) return;
      const finishing = e.loaded === e.total;
      mine.progress = { text: finishing ? `Saving ${file.name} on the PC…` : `Uploading ${file.name}, ${size(e.loaded)} of ${size(e.total)}`, part: finishing ? null : e.loaded / e.total };
      draw();
    });
    request.addEventListener('load', () => {
      if (request.status === 201) return done(`${file.name} is uploaded.`, false);
      let error = `Upload failed (${request.status})`;
      try { error = JSON.parse(request.responseText).error || error; } catch { /* not JSON: keep the status */ }
      done(error, true);
    });
    request.addEventListener('error', () => done('The upload stopped before it finished.', true));
    request.addEventListener('abort', () => done('Upload cancelled.', false));
    mine.request = request;
    mine.progress = { text: `Uploading ${file.name}`, part: 0 };
    draw();
    request.send(file);
  }

  picker.addEventListener('change', () => {
    const file = picker.files[0];
    picker.value = '';
    if (!file) return;
    if (file.size > MAX_BYTES) return say(`${file.name} is over 100 MB, the most that can be uploaded from here.`, true);
    send(file, false);
  });

  function tryClose() {
    // Closing would leave an upload running with nowhere to report.
    if (state?.request && !confirm('Stop the upload and close?')) return;
    state?.request?.abort();
    state = null;
    table.replaceChildren();
    crumbs.replaceChildren();
    dialog.close();
  }
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); tryClose(); });   // Escape
  window.addEventListener('beforeunload', (e) => { if (state?.request) e.preventDefault(); });

  function open(machine, server, canManage) {
    state = { machine, server, canManage, path: '', entries: [], total: 0, message: '', progress: null, request: null };
    title.textContent = `Files: ${server.name}`;
    if (!dialog.open) dialog.showModal();
    enter('');
  }

  window.RC_files = { open };
}());
