// link.js — approving an app's sign-in code (ronincitadel.com/link), on the
// person's own device. The code, PC name and answers go in as text only.

(function () {
  'use strict';

  const byId = (id) => document.getElementById(id);
  const WHY = {
    no_seat: ['No seat. ', 'Your account has no Vitals seat. Ask your organization’s owner for one.'],
    seat_removed: ['Seat taken back. ', 'Ask your organization’s owner.'],
    unpaid: ['Payment overdue. ', 'Your organization’s Vitals subscription is unpaid.'],
    cancelled: ['Subscription ended. ', 'Your organization’s Vitals subscription has ended.'],
    left_organization: ['Not a member. ', 'You are no longer in the organization that gave you the seat.'],
    account_locked: ['Account locked. ', 'Contact Ronin Citadel support.'],
  };
  let userCode = '';
  let pcName = '';

  function error(text) {
    byId('errorText').textContent = text;
    byId('errorBanner').classList.toggle('error', Boolean(text));
  }
  function heading(title, sub) {
    byId('title').textContent = title;
    byId('sub').textContent = sub;
  }
  function show(step) {
    for (const id of ['codeStep', 'checkStep', 'blocked']) byId(id).hidden = id !== step;
  }
  function blocked(...parts) {
    byId('blocked').replaceChildren(...parts);
    show('blocked');
  }
  const bold = (text) => Object.assign(document.createElement('b'), { textContent: text });

  async function call(path, body) {
    const res = await RC.apiFetch('/api/vitals' + path, { method: 'POST', body: JSON.stringify(body) }).catch(() => null);
    if (!res) { error('Could not reach the server. Try again in a moment.'); return null; }
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    if (data.code === 'two_step_required') {
      const link = Object.assign(document.createElement('a'), { href: '/dashboard', textContent: 'Open Citadel, then Account' });
      blocked(bold('Turn on two-step sign-in first. '), 'It is needed to sign in an app. ', link);
    } else if (WHY[data.reason]) {
      blocked(bold(WHY[data.reason][0]), WHY[data.reason][1]);
    } else {
      error(data.error || data.errors?.[0]?.message || 'That did not work. Try again in a moment.');
    }
    return null;
  }

  async function lookUp(code) {
    error('');
    const found = await call('/approve/lookup', { userCode: code });
    if (!found) return;
    if (found.reason) { blocked(bold(WHY[found.reason]?.[0] ?? ''), WHY[found.reason]?.[1] ?? 'This account has no licence.'); return; }
    const letters = code.toUpperCase().replace(/[^A-Z]/g, '');
    userCode = `${letters.slice(0, 4)}-${letters.slice(4)}`;
    pcName = found.pcName || '';
    heading('Sign in to Ronin Vitals?', 'Check this code matches the screen in front of you.');
    byId('shownCode').textContent = userCode;
    byId('appName').textContent = `Ronin Vitals ${found.appVersion}`;
    byId('pcName').textContent = pcName || 'Name not shared';
    byId('licenceName').textContent = `${found.organizationName} (organization)`;
    show('checkStep');
    byId('totp').focus();
  }

  byId('codeStep').addEventListener('submit', (event) => {
    event.preventDefault();
    lookUp(byId('userCode').value);
  });

  byId('checkStep').addEventListener('submit', async (event) => {
    event.preventDefault();
    error('');
    byId('approveBtn').disabled = true;
    const done = await call('/approve', { userCode, totp: byId('totp').value });
    byId('approveBtn').disabled = false;
    if (!done) return;
    heading('Signed in', `Ronin Vitals on ${pcName || 'that PC'} has your licence. It appears there in a few seconds.`);
    blocked('You can sign it out from your Account page at any time.');
  });

  byId('denyBtn').addEventListener('click', async () => {
    error('');
    if (!await call('/deny', { userCode })) return;
    heading('Cancelled', 'That code cannot be used now.');
    show(null);
  });

  // Signed in first, on this device; the code in the address survives the trip.
  RC.requireAuth(() => {
    const given = new URLSearchParams(window.location.search).get('code');
    show('codeStep');
    if (given) { byId('userCode').value = given.slice(0, 9); lookUp(given); } else byId('userCode').focus();
  });
})();
