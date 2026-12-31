// Staff tools on a user's page (sign out, lock, two-step reset) and the Security tab.
// The server decides what is allowed; buttons only appear for what the role holds.
(() => {
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const when = (value) => value ? new Date(value).toLocaleString() : '';
  const field = (name, label, type = 'text', extra = '') =>
    `<div class="field"><label class="field-label" for="security-${name}">${label}</label>` +
    `<input class="field-input" id="security-${name}" name="${name}" type="${type}" ${extra}></div>`;

  function account({ box, user, api, note, has, reload }) {
    const canSecure = has('users.secure') && !user.is_root;
    const canRecover = has('users.recover') && !user.is_root && user.totp_enabled;
    box.innerHTML = '<h3>Account security</h3>' +
      `<div class="st-meta">${user.locked_at ? 'Locked since ' + escapeHtml(when(user.locked_at)) : 'Not locked'} · ` +
      `${user.has_backup_email ? 'Has a backup email' : 'No backup email'}</div>` +
      (canSecure ? '<button class="btn btn-ghost btn-sm" type="button" data-security="sign-out">Sign out everywhere</button> ' +
        `<button class="btn btn-ghost btn-sm" type="button" data-security="lock">${user.locked_at ? 'Unlock account' : 'Lock account'}</button> ` : '') +
      (canRecover ? '<button class="btn btn-ghost btn-sm" type="button" data-security="reset">Reset two-step sign-in</button>' : '') +
      '<div data-form></div>';
    const slot = box.querySelector('[data-form]');

    function showForm(title, fields, button, send) {
      slot.innerHTML = `<form style="margin-top:var(--space-md);"><h4>${title}</h4>${fields}` +
        `<button class="btn btn-primary btn-sm" type="submit">${button}</button></form>`;
      slot.querySelector('form').addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = Object.fromEntries([...new FormData(event.target)].filter(([, value]) => value !== ''));
        try { await send(values); } catch (error) { note('error', error.message); }
      });
      slot.querySelector('input').focus();
    }
    const post = (path, body) => api(`/api/staff/users/${encodeURIComponent(user.id)}${path}`, { method: 'POST', body: JSON.stringify(body) });
    const asked = field('reason', 'Reason (kept on the record)', 'text', 'required maxlength="500"') +
      field('password', 'Your password', 'password', 'required autocomplete="current-password"');

    function codes(needsBackupCode) {
      const code = 'required inputmode="numeric" pattern="[0-9]{8}" maxlength="8" autocomplete="off"';
      showForm('Enter the codes they read to you',
        field('accountCode', 'Code from the account email', 'text', code) +
        (needsBackupCode ? field('backupCode', 'Code from the backup email', 'text', code) : ''),
        'Check codes', async (values) => {
          const result = await post('/two-step-reset/verify', values);
          note('success', 'Verified. Two-step sign-in turns off after ' + when(result.applyAfter) + ' unless they cancel.');
          slot.innerHTML = '';
        });
    }

    box.querySelectorAll('[data-security]').forEach((button) => button.addEventListener('click', () => {
      const action = button.dataset.security;
      if (action === 'sign-out') {
        showForm('Sign out everywhere', asked, 'Sign out', async (values) => {
          await post('/sign-out', values);
          note('success', 'Signed out on every device.');
          reload();
        });
      } else if (action === 'lock') {
        const locked = !user.locked_at;
        showForm(locked ? 'Lock account' : 'Unlock account', asked, locked ? 'Lock' : 'Unlock', async (values) => {
          await post('/lock', { ...values, locked });
          note('success', locked ? 'Account locked.' : 'Account unlocked.');
          reload();
        });
      } else {
        showForm('Reset two-step sign-in', (user.has_backup_email ? '' :
          field('identityNote', 'No backup email: how did you check who this is?', 'text', 'required minlength="5" maxlength="1000"')) + asked,
          'Email the codes', async (values) => {
            const result = await post('/two-step-reset', values);
            note(result.emailsSent ? 'success' : 'error', result.emailsSent ? 'Codes sent. They work for 30 minutes.' : 'An email could not be sent.');
            codes(result.needsBackupCode);
          });
      }
    }));
  }

  let call;
  async function events(context) {
    call = context;
    const form = document.getElementById('securityFilter');
    if (!form.dataset.ready) {
      form.dataset.ready = 'yes';
      form.addEventListener('submit', (event) => { event.preventDefault(); events(call); });
    }
    const query = new URLSearchParams();
    for (const [name, id] of [['user', 'securityUser'], ['address', 'securityAddress'], ['from', 'securityFrom'], ['to', 'securityTo']]) {
      const value = document.getElementById(id).value.trim();
      if (value) query.set(name, value);
    }
    try {
      const { entries } = await call.api('/api/staff/security?' + query);
      document.getElementById('securityRows').innerHTML = entries.length ? entries.map((entry) => {
        const details = Object.entries(entry.metadata ?? {}).map(([name, value]) => `${name}: ${value}`).join(', ');
        return `<tr><td>${escapeHtml(when(entry.created_at))}</td><td>${escapeHtml(entry.username)}</td><td>${escapeHtml(entry.action)}</td>` +
          `<td>${escapeHtml([entry.resource_type, entry.resource_id].filter(Boolean).join(' '))}</td><td>${escapeHtml(details)}</td></tr>`;
      }).join('') : '<tr><td colspan="5" class="st-empty">No events.</td></tr>';
    } catch (error) { call.note('error', error.message); }
  }

  // A person's Vitals licence files that hold a place, under their account tools.
  async function licenceFiles({ box, user, api, note, has }) {
    const { files } = await api(`/api/staff/users/${encodeURIComponent(user.id)}/vitals-files`);
    if (!files.length || !box.isConnected) return;
    const canRelease = has('users.secure') && !user.is_root;
    const section = document.createElement('div');
    section.innerHTML = '<h3>Vitals licence files</h3>' +
      `<div class="st-meta">${files.length === 1 ? '1 file holds a place' : `${files.length} files hold places`}. A saved file keeps working on a PC that is offline until its date.</div>` +
      '<div class="st-table-wrap"><table class="st-table"><thead><tr><th>File ID</th><th>Downloaded</th><th>Works until</th><th></th></tr></thead><tbody>' +
      files.map((f) => `<tr><td>${escapeHtml(f.fileId)}</td><td>${escapeHtml(when(f.createdAt))}</td><td>${escapeHtml(new Date(f.validUntil).toLocaleDateString())}</td>` +
        `<td>${canRelease ? `<button class="btn btn-ghost btn-sm" type="button" data-release="${escapeHtml(f.id)}">Release</button>` : ''}</td></tr>`).join('') +
      '</tbody></table></div><div data-release-form></div>';
    box.append(section);
    const slot = section.querySelector('[data-release-form]');
    section.querySelectorAll('[data-release]').forEach((button) => button.addEventListener('click', () => {
      const file = files.find((f) => f.id === button.dataset.release);
      slot.innerHTML = `<form style="margin-top:var(--space-md);"><h4>Release file ${escapeHtml(file.fileId)}</h4>` +
        `<p class="st-meta">The place frees up at once and Vitals stops using the file when it can reach Citadel. A PC that never goes online keeps working until ${escapeHtml(new Date(file.validUntil).toLocaleDateString())}. This does not use up the person's removals.</p>` +
        field('ticket', 'Ticket number (if there is one)', 'text', 'maxlength="20" autocomplete="off"') +
        field('reason', 'Reason (kept on the record)', 'text', 'required maxlength="500"') +
        field('password', 'Your password', 'password', 'required autocomplete="current-password"') +
        '<button class="btn btn-primary btn-sm" type="submit">Release file</button> <button class="btn btn-ghost btn-sm" type="button" data-cancel>Cancel</button></form>';
      slot.querySelector('[data-cancel]').addEventListener('click', () => { slot.innerHTML = ''; });
      slot.querySelector('form').addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = Object.fromEntries([...new FormData(event.target)].filter(([, value]) => value !== ''));
        try {
          await api(`/api/staff/users/${encodeURIComponent(user.id)}/vitals-files/${encodeURIComponent(file.id)}/release`, { method: 'POST', body: JSON.stringify(values) });
          note('success', `File ${file.fileId} released.`);
          section.remove();
          await licenceFiles({ box, user, api, note, has });
        } catch (error) { note('error', error.message); }
      });
      slot.querySelector('input').focus();
    }));
  }

  // "Find a licence file" on the Users tab. A result opens the person's page.
  function licenceFinder({ form, result, api, note }) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const id = new FormData(form).get('id').trim();
      if (!id) return;
      try {
        const { files } = await api('/api/staff/vitals-files?id=' + encodeURIComponent(id));
        result.innerHTML = files.length
          ? files.map((f) => `<div><a href="#" data-open="user" data-id="${escapeHtml(f.userId)}">${escapeHtml(f.username)}</a> · File ${escapeHtml(f.fileId)} · downloaded ${escapeHtml(when(f.createdAt))} · holds a place until ${escapeHtml(new Date(f.validUntil).toLocaleDateString())}</div>`).join('')
          : 'No file with that ID holds a place.';
      } catch (error) { note('error', error.message); }
    });
  }

  window.RC_staffSecurity = { account, events, licenceFiles, licenceFinder };
})();
