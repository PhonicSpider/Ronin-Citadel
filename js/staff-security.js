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

  window.RC_staffSecurity = { account, events };
})();
