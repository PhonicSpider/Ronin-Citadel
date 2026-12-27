// remove-server.js — removes a game server from a machine, with or without its files.
// Server Manager does the work and holds the rules; this dialog asks first.
//
// Public API: window.RC_removeServer.open(machine, server, stopped, onRemoved)

(function () {
  'use strict';

  const toast = (message, type) => window.RC_showToast?.(message, type);

  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  }

  const title = el('h2', '', 'Remove server');
  const about = el('p', '', 'The server leaves this list and Server Manager, and its firewall rules are removed. Its files stay on the PC unless you tick the box below.');
  const files = el('input');
  files.type = 'checkbox';
  const filesLabel = el('label', 'as-check', files, el('span', '', 'Also uninstall: delete its files from the PC'));
  const filesNote = el('small', 'dim', 'The world is backed up first and the backup is kept, which can take a few minutes. Only a folder that Server Manager downloaded itself is deleted; servers installed before this update are refused.');
  const typed = el('input', 'modal-input');
  typed.type = 'text';
  typed.autocomplete = 'off';
  typed.spellcheck = false;
  const typedLabel = el('span', '');
  const notice = el('div', 'sf-notice');
  notice.setAttribute('role', 'status');
  const go = el('button', 'btn mm-danger-btn', 'Remove server');
  go.type = 'submit';
  const cancel = el('button', 'btn btn-ghost', 'Cancel');
  cancel.type = 'button';
  const form = el('form', 'as-body', about, filesLabel, filesNote,
    el('label', 'as-field', typedLabel, typed), notice, el('div', 'btn-row', go, cancel));
  const dialog = el('dialog', 'sf-dialog as-dialog', title, form);
  dialog.setAttribute('aria-label', 'Remove server');
  document.body.append(dialog);

  let ctx = null;   // { machine, server, stopped, onRemoved, busy }

  function say(text, tone) {
    notice.textContent = text;
    notice.className = tone ? `sf-notice ${tone}` : 'sf-notice';
  }
  function update() {
    go.disabled = !ctx || !ctx.stopped || ctx.busy || typed.value !== ctx.server.name;
    go.textContent = files.checked ? 'Uninstall server' : 'Remove server';
  }

  function open(machine, server, stopped, onRemoved) {
    ctx = { machine, server, stopped, onRemoved, busy: false };
    title.textContent = `Remove ${server.name}?`;
    typedLabel.textContent = `Type ${server.name} to confirm`;
    typed.value = '';
    files.checked = false;
    say(stopped ? '' : 'Stop the server first, then remove it.', stopped ? '' : 'is-warn');
    update();
    dialog.showModal();
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const mine = ctx;
    if (go.disabled) return;
    mine.busy = true;
    say(files.checked ? 'Backing up and uninstalling…' : 'Removing…');
    update();
    try {
      const res = await RC.apiFetch(`/api/agent/${encodeURIComponent(mine.machine.id)}/uninstall`, {
        method: 'POST',
        body: JSON.stringify({ gameServer: mine.server.rsm_id, confirmName: typed.value, deleteFiles: files.checked }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
      toast(data.pending
        ? `Server Manager is still working on ${mine.server.name}. It leaves the list when done; if it stays, the Activity tab says why.`
        : `${mine.server.name} ${data.filesDeleted ? 'uninstalled' : 'removed'}.`, 'success');
      if (ctx !== mine) return;
      dialog.close();
      mine.onRemoved?.();
    } catch (err) {
      if (ctx !== mine) return;
      mine.busy = false;
      say(err.message, 'is-error');
      update();
    }
  });
  typed.addEventListener('input', update);
  files.addEventListener('change', update);
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { ctx = null; });

  window.RC_removeServer = { open };
}());
