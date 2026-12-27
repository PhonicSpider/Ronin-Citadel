// machine-modals.js — Add Machine, Machine Setup and Remove Machine dialogs for the dashboard.
//
// Both are owner-only (the backend enforces it; the sidebar dims them below that
// role). Adding a machine leads straight into its token dialog, since a machine
// without a token cannot connect. Rows are built with textContent: machine and
// token labels come from the database.
//
// Machine Setup holds what the owner does once per machine: agent tokens and which
// machine to land on after sign-in. Removing one is on the Machines page (type its
// name to confirm).
//
// Public API: window.RC_machineModals = { openAddMachine(), openTokens(machine?), openRemove(machine) }.

(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const dash  = () => window.RC_dashboard;
  const toast = (msg, type) => { if (typeof window.RC_showToast === 'function') window.RC_showToast(msg, type); };

  function openModal(id)  { $(id)?.classList.add('open'); }
  function closeModal(id) { $(id)?.classList.remove('open'); }
  function showError(el, msg) { el.textContent = msg; el.classList.add('visible'); }
  function clearError(el)     { el.classList.remove('visible'); }
  function fmtDate(iso) {
    return iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'never';
  }

  // ── Connection code ─────────────────────────────────────────────────────────
  // Everything Server Manager needs, as one string to paste. It holds the token,
  // so it is as secret as the token. Format: "rsm1." + unpadded base64url JSON.
  function connectionCode({ url, org, machine, token, orgName, machineName }) {
    const details = { url, org, machine, token };
    if (orgName) details.orgName = orgName;
    if (machineName) details.machineName = machineName;
    const bytes = new TextEncoder().encode(JSON.stringify(details));
    const base64 = btoa(String.fromCharCode(...bytes));
    return 'rsm1.' + base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  window.RC_connectionCode = connectionCode;

  // ── Add Machine ─────────────────────────────────────────────────────────────
  function openAddMachine() {
    $('addMachineName').value = '';
    $('addMachineDesc').value = '';
    clearError($('addMachineError'));
    openModal('addMachineModal');
    setTimeout(() => $('addMachineName').focus(), 60);
  }

  async function submitAddMachine() {
    const errEl = $('addMachineError');
    const btn   = $('addMachineSubmit');
    const name  = $('addMachineName').value.trim();
    const desc  = $('addMachineDesc').value.trim();
    clearError(errEl);

    if (!name) { showError(errEl, 'Name is required.'); return; }
    if (!dash().orgId()) { showError(errEl, 'No organization selected.'); return; }

    btn.disabled = true; btn.textContent = 'Adding…';
    try {
      const body = { orgId: dash().orgId(), name, ...(desc ? { description: desc } : {}) };
      const res  = await RC.apiFetch('/api/machines', { method: 'POST', body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { showError(errEl, data.error || 'Failed to add machine.'); return; }

      closeModal('addMachineModal');
      toast(`${data.machine.name} added.`, 'success');
      await dash().reloadMachines();
      window.RC_view?.open(data.machine);
      openTokens(data.machine);   // next step: give the new machine a token
    } catch (err) {
      showError(errEl, err.message || 'Failed to add machine.');
    } finally {
      btn.disabled = false; btn.textContent = 'Add Machine';
    }
  }

  // ── Agent Tokens ────────────────────────────────────────────────────────────
  let _machine = null;   // { id, slug, name }

  async function openTokens(machine) {
    machine = machine || dash().machine();
    if (!machine) { toast('Pick a machine first.', 'error'); return; }
    _machine = machine;
    $('tokensMachineName').textContent = machine.name;
    $('tokenLabelInput').value = '';
    clearReveal();   // a token from an earlier open must not linger
    clearError($('tokensError'));
    renderDefault();
    openModal('tokensModal');
    await loadTokens();
  }

  async function loadTokens() {
    const list = $('tokensList');
    list.textContent = '';
    const loading = document.createElement('div');
    loading.className = 'mm-empty';
    loading.textContent = 'Loading…';
    list.appendChild(loading);

    let tokens = [];
    try {
      const res  = await RC.apiFetch(`/api/machines/${encodeURIComponent(_machine.id)}/tokens`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { list.textContent = ''; showError($('tokensError'), data.error || 'Could not load tokens.'); return; }
      tokens = data.tokens ?? [];
    } catch (err) {
      list.textContent = '';
      showError($('tokensError'), err.message || 'Could not load tokens.');
      return;
    }

    list.textContent = '';
    if (!tokens.length) {
      const empty = document.createElement('div');
      empty.className = 'mm-empty';
      empty.textContent = 'No tokens yet. Generate one below.';
      list.appendChild(empty);
      return;
    }
    tokens.forEach(t => list.appendChild(tokenRow(t)));
  }

  function tokenRow(t) {
    const row = document.createElement('div');
    row.className = 'mm-token-row' + (t.revoked ? ' revoked' : '');

    const main = document.createElement('div');
    main.className = 'mm-token-main';
    const label = document.createElement('div');
    label.className = 'mm-token-label';
    label.textContent = t.label || '(no label)';
    const meta = document.createElement('div');
    meta.className = 'mm-token-meta';
    meta.textContent = `${t.revoked ? 'Revoked · ' : ''}Created ${fmtDate(t.created_at)} · Last used ${fmtDate(t.last_seen)}`;
    main.append(label, meta);
    row.appendChild(main);

    if (!t.revoked) {
      const btn = document.createElement('button');
      btn.className = 'btn btn-ghost';
      btn.textContent = 'Revoke';
      btn.addEventListener('click', () => {
        // Two-click confirm without a blocking dialog.
        if (btn.dataset.armed !== '1') {
          btn.dataset.armed = '1';
          btn.textContent = 'Confirm?';
          setTimeout(() => { btn.dataset.armed = '0'; btn.textContent = 'Revoke'; }, 2500);
          return;
        }
        revokeToken(t.id);
      });
      row.appendChild(btn);
    }
    return row;
  }

  async function generateToken() {
    const errEl = $('tokensError');
    const btn   = $('tokenGenerate');
    const label = $('tokenLabelInput').value.trim();
    clearError(errEl);
    if (!label) { showError(errEl, 'Give the token a label, for example "Home RSM".'); return; }

    btn.disabled = true; btn.textContent = 'Generating…';
    try {
      const res  = await RC.apiFetch(`/api/machines/${encodeURIComponent(_machine.id)}/tokens`, {
        method: 'POST', body: JSON.stringify({ label }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { showError(errEl, data.error || 'Failed to generate token.'); return; }

      const details = {
        url: window.location.origin, org: dash().orgSlug() || '', machine: _machine.slug,
        token: data.token.rawToken,
        orgName: (dash().orgs() || []).find(o => o.slug === dash().orgSlug())?.name,
        machineName: _machine.name,
      };
      $('tokenRevealCode').textContent    = connectionCode(details);
      $('tokenRevealValue').textContent   = details.token;
      $('tokenRevealPortal').textContent  = details.url;
      $('tokenRevealOrg').textContent     = details.org;
      $('tokenRevealMachine').textContent = details.machine;
      $('tokenReveal').hidden = false;
      $('tokenLabelInput').value = '';
      await loadTokens();
    } catch (err) {
      showError(errEl, err.message || 'Failed to generate token.');
    } finally {
      btn.disabled = false; btn.textContent = 'Generate token';
    }
  }

  async function revokeToken(tokenId) {
    clearError($('tokensError'));
    try {
      const res  = await RC.apiFetch(`/api/machines/${encodeURIComponent(_machine.id)}/tokens/${encodeURIComponent(tokenId)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { showError($('tokensError'), data.error || 'Failed to revoke token.'); return; }
      toast('Token revoked.', 'success');
      await loadTokens();
    } catch (err) {
      showError($('tokensError'), err.message || 'Failed to revoke token.');
    }
  }

  async function copyFrom(id, what) {
    try {
      await navigator.clipboard.writeText($(id).textContent);
      toast(`${what} copied.`, 'success', 2000);
    } catch {
      toast(`Could not copy. Select the ${what.toLowerCase()} and copy it by hand.`, 'error');
    }
  }

  // Takes the one-time secrets off the page.
  function clearReveal() {
    $('tokenRevealCode').textContent = '';
    $('tokenRevealValue').textContent = '';
    $('tokenReveal').hidden = true;
  }

  // ── Sign-in default ─────────────────────────────────────────────
  function renderDefault() {
    const isDefault = dash().defaultMachineSlug() === _machine.slug;
    $('defaultMachineText').textContent = isDefault
      ? 'You land on this machine after signing in.'
      : 'Open this machine first after you sign in?';
    $('defaultMachineBtn').hidden = isDefault;
  }

  async function makeDefault() {
    clearError($('tokensError'));
    try {
      const res  = await RC.apiFetch(`/api/machines/${encodeURIComponent(_machine.id)}/set-default`, { method: 'PATCH' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { showError($('tokensError'), data.error || 'Could not set the default machine.'); return; }
      dash().setDefaultMachineSlug(_machine.slug);
      renderDefault();
      toast('Default machine updated.', 'success', 2200);
    } catch (err) {
      showError($('tokensError'), err.message || 'Could not set the default machine.');
    }
  }

  // ── Removing a machine ─────────────────────────────────────────────────────
  function openRemove(machine) {
    _machine = { id: machine.id, slug: machine.slug, name: machine.name };
    $('removeMachineName').textContent = machine.name;
    $('deleteMachineInput').value = '';
    $('deleteMachineBtn').disabled = true;
    clearError($('removeMachineError'));
    openModal('removeMachineModal');
  }

  async function deleteMachine() {
    const errEl = $('removeMachineError');
    clearError(errEl);
    // The button is only enabled when the name matches, but check again: the DOM is editable.
    if ($('deleteMachineInput').value !== _machine.name) { showError(errEl, 'Type the machine name exactly to confirm.'); return; }
    const btn = $('deleteMachineBtn');
    btn.disabled = true;
    try {
      const res  = await RC.apiFetch(`/api/machines/${encodeURIComponent(_machine.id)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { showError(errEl, data.error || 'Could not remove the machine.'); btn.disabled = false; return; }

      const name = _machine.name;
      closeModal('removeMachineModal');
      if (dash().machine()?.id === _machine.id) dash().setMachine(null);
      if (dash().defaultMachineSlug() === _machine.slug) dash().setDefaultMachineSlug(null);
      await dash().reloadMachines();
      toast(`${name} removed.`, 'success');
      window.RC_view?.refresh();
    } catch (err) {
      showError(errEl, err.message || 'Could not remove the machine.');
      btn.disabled = false;
    }
  }

  function closeTokens() {
    clearReveal();   // drop the one-time token from the page as soon as the dialog closes
    closeModal('tokensModal');
  }

  // ── Wiring ──────────────────────────────────────────────────────────────────
  $('addMachineSubmit')?.addEventListener('click', submitAddMachine);
  $('addMachineCancel')?.addEventListener('click', () => closeModal('addMachineModal'));
  $('addMachineName')?.addEventListener('keydown', e => { if (e.key === 'Enter') submitAddMachine(); });

  $('tokenGenerate')?.addEventListener('click', generateToken);
  $('tokenLabelInput')?.addEventListener('keydown', e => { if (e.key === 'Enter') generateToken(); });
  $('tokenRevealCodeCopy')?.addEventListener('click', () => copyFrom('tokenRevealCode', 'Connection code'));
  $('tokenRevealCopy')?.addEventListener('click', () => copyFrom('tokenRevealValue', 'Token'));
  $('tokensClose')?.addEventListener('click', closeTokens);
  $('defaultMachineBtn')?.addEventListener('click', makeDefault);
  $('deleteMachineBtn')?.addEventListener('click', deleteMachine);
  $('removeMachineCancel')?.addEventListener('click', () => closeModal('removeMachineModal'));
  $('deleteMachineInput')?.addEventListener('input', () => {
    $('deleteMachineBtn').disabled = !_machine || $('deleteMachineInput').value !== _machine.name;
  });

  // Clicking the backdrop closes, as with the other dialogs. The token is cleared too.
  $('addMachineModal')?.addEventListener('click', function (e) { if (e.target === this) closeModal('addMachineModal'); });
  $('tokensModal')?.addEventListener('click', function (e) { if (e.target === this) closeTokens(); });

  window.RC_machineModals = { openAddMachine, openTokens, openRemove };
}());
