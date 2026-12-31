// The backup email box on the account settings page.
document.addEventListener('DOMContentLoaded', () => {
  const byId = (id) => document.getElementById(id);
  const say = (kind, message) => {
    const alert = byId('backupAlert');
    alert.className = 'alert alert-' + kind;
    alert.textContent = message;
    alert.style.display = 'block';
  };
  async function send(path, method, body) {
    const response = await RC.apiFetch('/api/users' + path, { method, body: body && JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Request failed.');
    return data;
  }
  async function show() {
    const { user } = await send('/me', 'GET');
    byId('backupCurrent').textContent = user.backupEmail ? 'Now: ' + user.backupEmail : 'None added yet.';
    byId('backupRemove').hidden = !user.backupEmail;
    byId('backupTotpField').hidden = !user.totpEnabled;
  }
  // The password, and the authenticator code where two-step is on.
  const proof = () => ({ password: byId('backupPassword').value,
    ...(byId('backupTotp').value ? { totp: byId('backupTotp').value } : {}) });
  const attempt = async (action) => { try { await action(); } catch (error) { say('error', error.message); } };

  byId('backupForm').addEventListener('submit', (event) => {
    event.preventDefault();
    attempt(async () => {
      await send('/backup-email', 'PUT', { email: byId('backupAddress').value, ...proof() });
      byId('backupConfirm').hidden = false;
      say('success', 'We sent a code to that address.');
    });
  });
  byId('backupConfirm').addEventListener('submit', (event) => {
    event.preventDefault();
    attempt(async () => {
      await send('/backup-email/confirm', 'POST', { code: byId('backupCode').value });
      byId('backupConfirm').hidden = true;
      byId('backupForm').reset();
      say('success', 'Backup email added.');
      await show();
    });
  });
  byId('backupRemove').addEventListener('click', () => attempt(async () => {
    await send('/backup-email', 'DELETE', proof());
    say('success', 'Backup email removed.');
    await show();
  }));
  attempt(show);
});
