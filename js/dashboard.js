// dashboard.js — Ronin Citadel dashboard controller.
//
// Extracted from the former inline <script> in dashboard.html. Responsibilities:
//   • boot the page via initShell()
//   • resolve the selected org's role and drive the spider web (webInit)
//   • toast notifications (window.RC_showToast)
//   • machine-context resolution for machine-level actions
//   • firewall panel (view / add / remove with a rule picker) via the portal relay
//   • RSM status / restart relays
//   • change-password modal
//
// All machine commands route through POST /api/agent/:machineId/command, which the
// backend relays to the RSM agent over WSS.

(function () {
  'use strict';

  // ── Shared context ──────────────────────────────────────────────────────────
  // orgs and machines feed the spider web's data-driven levels (Change Org, Machines).
  const ctx = { orgSlug: null, orgId: null, role: 'viewer', machine: null, orgs: [], machines: [] };

  function escHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // ── Toasts ──────────────────────────────────────────────────────────────────
  function showToast(message, type = 'info', durationMs = 4000) {
    const container = document.getElementById('toastContainer');
    if (!container) { console.log('[RC]', message); return; }
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.2s';
      setTimeout(() => toast.remove(), 200);
    }, durationMs);
  }
  window.RC_showToast = showToast;

  // ── Boot ─────────────────────────────────────────────────────────────────────
  initShell('dashboard', async function (user, orgSlug) {
    ctx.orgSlug = orgSlug || null;
    setNavLinks();

    // Resolve the user's role for the *selected* org. Role is per-org, so we read
    // it from the org list (each row carries the caller's membership role).
    ctx.role = await resolveOrgRole(orgSlug, user);
    await loadMachines();
    setNavLinks();

    // Start the spider web with the resolved role (dims the nodes it can't use).
    if (typeof webInit === 'function') webInit(ctx.role);

    if (RC.DEV_MODE) {
      document.getElementById('devBadge').style.display = 'flex';
      const section = document.getElementById('sidebarServers');
      section.innerHTML = '<div class="sb-label">Servers</div>'
        + '<div style="font-size:11px;color:var(--text-muted);padding:4px 0;">Dev mode — no API calls.</div>';
      return;
    }

    await loadSidebarServers();
  });

  // Returns the caller's role string for the selected org (defaults to viewer).
  async function resolveOrgRole(orgSlug, user) {
    if (RC.DEV_MODE) return (user && user.role) || 'admin';
    try {
      const res  = await RC.apiFetch('/api/orgs');
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.orgs)) return 'viewer';

      // /dashboard (and /dashboard/orgs, /dashboard/settings) are the generic portal
      // addresses, not an organization. Without a real org slug, use the first org.
      // A dot means a file name (/dashboard.html), never an organization.
      const wanted = orgSlug && orgSlug !== 'dashboard' && !orgSlug.includes('.') ? orgSlug : null;
      let org = wanted ? data.orgs.find(o => o.slug === wanted) : data.orgs[0];
      if (!org) {
        // Mistyped, renamed, or not theirs: show one they do have, and say so. The
        // web then rewrites the address to match what is on screen.
        org = data.orgs[0];
        ctx.orgSlug = null;
        if (org) showToast(`You have no organization at /${wanted}. Showing ${org.name}.`, 'error');
      }
      ctx.orgs = data.orgs;
      if (org) {
        ctx.orgId = org.id;
        ctx.orgSlug = org.slug;
        return org.role || 'viewer';
      }
    } catch { /* fall through */ }
    return 'viewer';
  }

  // Sidebar links follow the selected org. /dashboard stands in until one is known.
  function setNavLinks() {
    const slug = ctx.orgSlug || 'dashboard';
    const set = (id, path) => { const a = document.getElementById(id); if (a) a.href = '/' + slug + path; };
    set('navOrgs', '/orgs');
    set('navMachines', '/machines');
    set('navSettings', '/settings');
  }

  // Machines of the selected org, for the web's Machines level. The old list stays
  // in place until the new one arrives (the web may be drawing from it); a failure
  // keeps what we had. Callers that change org clear it first.
  async function loadMachines() {
    if (RC.DEV_MODE || !ctx.orgId) { ctx.machines = []; return; }
    const orgId = ctx.orgId;
    try {
      const res  = await RC.apiFetch(`/api/machines?orgId=${orgId}`);
      const data = await res.json();
      if (res.ok && orgId === ctx.orgId) ctx.machines = data.machines ?? [];
    } catch { /* keep the previous list */ }
  }

  // The machine the signed-in user lands on (a per-user, per-org setting kept on the org row).
  const currentOrg = () => ctx.orgs.find(o => o.id === ctx.orgId) || null;
  const defaultMachineSlug = () => currentOrg()?.default_machine_slug || null;
  function setDefaultMachineSlug(slug) { const org = currentOrg(); if (org) org.default_machine_slug = slug; }

  function setMachine(machine) {
    ctx.machine = machine ? { id: machine.id, slug: machine.slug, name: machine.name } : null;
  }

  // Switch to another organization: role, machines and links follow it. The web
  // redraws Home afterwards.
  async function switchOrg(slug) {
    const org = ctx.orgs.find(o => o.slug === slug);
    if (!org) throw new Error('Organization not found.');
    ctx.orgId = org.id;
    ctx.orgSlug = org.slug;
    ctx.role = org.role || 'viewer';
    ctx.machines = [];
    setMachine(null);
    closeFirewall();
    window.RC_gameServers?.close();
    await loadMachines();
    setNavLinks();
    if (typeof window.webSetRole === 'function') window.webSetRole(ctx.role);
  }

  // ── Sidebar servers ───────────────────────────────────────────────────────────
  async function loadSidebarServers() {
    const section = document.getElementById('sidebarServers');

    // The org list was already fetched at boot (resolveOrgRole); no second request.
    if (!ctx.orgs.length) {
      section.innerHTML = '<div class="sb-label">Servers</div>'
        + '<div style="font-size:11px;color:var(--text-muted);padding:4px 0;">No orgs yet — <a href="/dashboard/orgs" style="color:var(--cyan-dim);">create one</a>.</div>';
      return;
    }

    const results = await Promise.all(
      ctx.orgs.map(org => RC.apiFetch(`/api/servers?orgId=${org.id}`)
        .then(async r => ({ ok: r.ok, ...(await r.json().catch(() => ({}))) }))
        .catch(() => ({ ok: false })))
    );

    const servers = results.flatMap(r => r.servers ?? []);
    section.innerHTML = `<div class="sb-label">Servers (${servers.length})</div>`;

    if (servers.length === 0) {
      // A viewer is refused the server list (moderators and above see it); say so rather than "none".
      const refused = results.length > 0 && results.every(r => !r.ok);
      section.innerHTML += '<div style="font-size:11px;color:var(--text-muted);padding:4px 0;">'
        + (refused ? 'Server lists are for moderators and above.' : 'No servers yet.') + '</div>';
      return;
    }

    servers.forEach(srv => {
      const div = document.createElement('div');
      const state = srv.status?.toLowerCase();
      div.className = 'server-entry ' + (state === 'online' || state === 'starting' ? state : 'offline');
      if (state === 'starting') div.title = 'Starting';
      const dot  = document.createElement('span');
      dot.className = 'status-dot';
      const name = document.createElement('span');
      name.className = 'server-name';
      name.textContent = srv.name;          // server names come from the database
      if (srv.status === 'unreachable') div.title = "Can't reach this server";
      div.append(dot, name);
      section.appendChild(div);
    });
  }

  // ── Machine context ───────────────────────────────────────────────────────────
  // Machine-level actions act on the machine chosen in the web (Machines level, or
  // the machine address). There is nothing to guess or prompt for any more.
  // Returns { id, slug, name }, or null with a message if none is selected.
  async function ensureMachine() {
    if (ctx.machine) return ctx.machine;
    showToast('Open a machine from Machines first.', 'error');
    return null;
  }

  // ── Relay helper ──────────────────────────────────────────────────────────────
  // POSTs a command to the portal relay and returns the agent's data payload.
  async function relay(machineId, body) {
    const res  = await RC.apiFetch(`/api/agent/${encodeURIComponent(machineId)}/command`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
    return json.data; // agent response data
  }

  // ── Firewall panel ──────────────────────────────────────────────────────────────
  const fwPanel = () => document.getElementById('firewallPanel');

  async function openFirewall(mode, forceRefresh) {
    const machine = await ensureMachine();
    if (!machine) return;

    const panel = fwPanel();
    if (!panel) { showToast('Firewall panel unavailable.', 'error'); return; }

    document.getElementById('firewallMachineName').textContent = machine.name;
    panel.hidden = false;
    panel.classList.add('open');

    // Toggle the add form depending on the requested mode.
    document.getElementById('firewallAddForm').style.display = (mode === 'add') ? 'block' : 'none';

    await refreshFirewall(forceRefresh !== false);
  }

  function closeFirewall() {
    const panel = fwPanel();
    if (panel) { panel.classList.remove('open'); setTimeout(() => { panel.hidden = true; }, 250); }
  }

  async function refreshFirewall(showFlash) {
    const machine = ctx.machine;
    if (!machine) return;
    const listEl = document.getElementById('firewallRules');
    listEl.innerHTML = '<div style="color:var(--text-muted);font-size:12px;padding:6px 0;">Loading…</div>';

    let rules;
    try {
      const data = await relay(machine.id, { action: 'firewall', firewall: { op: 'list' } });
      rules = Array.isArray(data?.rules) ? data.rules : [];
    } catch (err) {
      listEl.innerHTML = `<div style="color:var(--red-text);font-size:12px;">${escHtml(err.message)}</div>`;
      return;
    }

    if (!rules.length) {
      listEl.innerHTML = '<div style="color:var(--text-muted);font-size:12px;padding:6px 0;">No Ronin Portier firewall rules.</div>';
    } else {
      listEl.innerHTML = '';
      rules.forEach(rule => listEl.appendChild(renderRuleRow(rule)));
    }
    if (showFlash) showToast('Firewall rules refreshed.', 'success', 1800);
  }

  // One row = name/proto/port + enable toggle + Remove button (the "rule picker").
  function renderRuleRow(rule) {
    const row = document.createElement('div');
    row.className = 'fw-rule';
    const enabled = String(rule.enabled).toLowerCase() === 'true' || rule.enabled === true;
    row.innerHTML =
      `<div class="fw-rule-info">
         <span class="fw-rule-name">${escHtml(rule.name || '(unnamed)')}</span>
         <span class="fw-rule-meta">${escHtml(rule.protocol || '?')} · port ${escHtml(rule.port || '?')}</span>
       </div>`;

    const toggle = document.createElement('button');
    toggle.className = 'btn btn-ghost fw-btn';
    toggle.textContent = enabled ? 'Disable' : 'Enable';
    toggle.addEventListener('click', () => doFirewall('toggle', { name: rule.name, enabled: !enabled }, `Rule ${enabled ? 'disabled' : 'enabled'}.`));

    const remove = document.createElement('button');
    remove.className = 'btn fw-btn fw-btn-danger';
    remove.textContent = 'Remove';
    remove.addEventListener('click', () => {
      if (!confirmInline(remove, 'Confirm?')) return;
      doFirewall('remove', { name: rule.name }, 'Rule removed.');
    });

    const actions = document.createElement('div');
    actions.className = 'fw-rule-actions';
    actions.append(toggle, remove);
    row.appendChild(actions);
    return row;
  }

  // Two-click inline confirm to avoid blocking confirm() dialogs.
  function confirmInline(btn, confirmText) {
    if (btn.dataset.armed === '1') { btn.dataset.armed = '0'; return true; }
    const original = btn.textContent;
    btn.dataset.armed = '1';
    btn.textContent = confirmText;
    setTimeout(() => { if (btn.dataset.armed === '1') { btn.dataset.armed = '0'; btn.textContent = original; } }, 2500);
    return false;
  }

  async function doFirewall(op, rule, successMsg) {
    const machine = ctx.machine;
    if (!machine) return;
    try {
      await relay(machine.id, { action: 'firewall', firewall: { op, rule } });
      showToast(successMsg, 'success', 2200);
      await refreshFirewall(false);
    } catch (err) {
      showToast(err.message || 'Firewall action failed.', 'error');
    }
  }

  async function submitAddRule() {
    const name = document.getElementById('fwName').value.trim();
    const port = document.getElementById('fwPort').value.trim();
    const tcp  = document.getElementById('fwTcp').checked;
    const udp  = document.getElementById('fwUdp').checked;

    if (!name)            { showToast('Rule name is required.', 'error'); return; }
    if (!/^\d{1,5}$/.test(port) || +port < 1 || +port > 65535) { showToast('Port must be 1–65535.', 'error'); return; }
    if (!tcp && !udp)     { showToast('Select TCP, UDP, or both.', 'error'); return; }

    const btn = document.getElementById('fwAddBtn');
    btn.disabled = true; btn.textContent = 'Adding…';
    try {
      await relay(ctx.machine.id, { action: 'firewall', firewall: { op: 'add', rule: { displayName: name, port: +port, tcp, udp } } });
      showToast('Firewall rule added.', 'success', 2200);
      document.getElementById('fwName').value = '';
      document.getElementById('fwPort').value = '';
      await refreshFirewall(false);
    } catch (err) {
      showToast(err.message || 'Failed to add rule.', 'error');
    } finally {
      btn.disabled = false; btn.textContent = 'Add Rule';
    }
  }

  // ── RSM status / restart relays ─────────────────────────────────────────────────
  async function rsmStatus() {
    const machine = await ensureMachine();
    if (!machine) return;
    try {
      const data = await relay(machine.id, { action: 'system', system: { op: 'status' } });
      showToast(`RSM ${data.version ?? '?'} · ${data.online ?? 0}/${data.servers ?? 0} servers online (${data.platform ?? '?'}).`, 'info', 6000);
    } catch (err) {
      showToast(err.message || 'Failed to get RSM status.', 'error');
    }
  }

  async function rsmRestart() {
    const machine = await ensureMachine();
    if (!machine) throw new Error('No machine selected.');
    const data = await relay(machine.id, { action: 'system', system: { op: 'restart' } });
    showToast(data.message || 'RSM is restarting…', 'success', 5000);
  }

  // ── Live console ─────────────────────────────────────────────────────────────
  async function openConsole() {
    const machine = await ensureMachine();
    if (!machine) return;
    if (typeof window.RC_openConsole !== 'function') { showToast('Console unavailable.', 'error'); return; }
    window.RC_openConsole(machine.id, machine.name);
  }

  async function openServers() {
    const machine = await ensureMachine();
    if (machine) window.RC_gameServers?.open(machine);
  }

  // Expose the controller for spiderweb.js's action dispatcher.
  window.RC_dashboard = {
    ensureMachine, openFirewall, closeFirewall, refreshFirewall, rsmStatus, rsmRestart, openConsole, openServers,
    role: () => ctx.role,
    // data for the spider web
    orgSlug: () => ctx.orgSlug, orgId: () => ctx.orgId, orgs: () => ctx.orgs, machines: () => ctx.machines, machine: () => ctx.machine,
    setMachine, switchOrg, reloadMachines: loadMachines,
    defaultMachineSlug, setDefaultMachineSlug,
  };

  // ── Change-password modal ──────────────────────────────────────────────────────
  function closeModal(id) { document.getElementById(id)?.classList.remove('open'); }

  async function changePassword() {
    const current = document.getElementById('pwdCurrent').value;
    const newPwd  = document.getElementById('pwdNew').value;
    const confirm = document.getElementById('pwdConfirm').value;
    const errEl   = document.getElementById('pwdModalError');
    const btn     = document.getElementById('pwdSaveBtn');

    errEl.classList.remove('visible');

    if (!current || !newPwd || !confirm) { errEl.textContent = 'All fields are required.'; errEl.classList.add('visible'); return; }
    if (newPwd !== confirm)              { errEl.textContent = 'New passwords do not match.'; errEl.classList.add('visible'); return; }
    if (newPwd.length < 12)              { errEl.textContent = 'New password must be at least 12 characters.'; errEl.classList.add('visible'); return; }

    btn.disabled = true; btn.textContent = 'Saving…';

    const res  = await RC.apiFetch('/api/users/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword: current, newPassword: newPwd }),
    });
    const data = await res.json();

    btn.disabled = false; btn.textContent = 'Save Password';

    if (!res.ok) { errEl.textContent = data.error ?? 'Failed to update password.'; errEl.classList.add('visible'); return; }

    closeModal('changePasswordModal');
    ['pwdCurrent', 'pwdNew', 'pwdConfirm'].forEach(id => { document.getElementById(id).value = ''; });
    showToast('Password updated. Other sessions have been signed out.', 'success');
  }

  // ── DOM wiring ─────────────────────────────────────────────────────────────────
  document.getElementById('pwdSaveBtn')?.addEventListener('click', changePassword);
  document.getElementById('pwdCancelBtn')?.addEventListener('click', () => closeModal('changePasswordModal'));
  ['pwdCurrent', 'pwdNew', 'pwdConfirm'].forEach(id => {
    document.getElementById(id)?.addEventListener('keydown', e => { if (e.key === 'Enter') changePassword(); });
  });
  document.getElementById('changePasswordModal')?.addEventListener('click', function (e) {
    if (e.target === this) closeModal('changePasswordModal');
  });

  document.getElementById('firewallClose')?.addEventListener('click', closeFirewall);
  document.getElementById('firewallRefresh')?.addEventListener('click', () => refreshFirewall(true));
  document.getElementById('firewallAddToggle')?.addEventListener('click', () => {
    const form = document.getElementById('firewallAddForm');
    form.style.display = form.style.display === 'none' ? 'block' : 'none';
  });
  document.getElementById('fwAddBtn')?.addEventListener('click', submitAddRule);
}());
