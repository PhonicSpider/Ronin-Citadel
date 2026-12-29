// dashboard.js — Ronin Citadel dashboard controller.
//
//   • boot the page via initShell()
//   • resolve the selected org's role and its machines, then start the view
//     (dashboard-view.js)
//   • toast notifications (window.RC_showToast)
//   • the firewall list (view / add / toggle / remove) via the portal relay
//   • the Server Manager restart relay
//
// All machine commands route through POST /api/agent/:machineId/command, which the
// backend relays to the RSM agent over WSS.

(function () {
  'use strict';

  // ── Shared context ──────────────────────────────────────────────────────────
  // orgs and machines feed the sidebar.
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

    if (RC.DEV_MODE) document.getElementById('devBadge').style.display = 'flex';
    window.RC_view.init();
  });

  const DEV_PERMISSIONS = ['organization.view', 'servers.view', 'servers.power', 'servers.force_kill', 'servers.auto_restart',
    'console.view', 'console.command', 'players.details', 'players.act', 'backups.manage', 'backups.restore', 'firewall.manage',
    'server_manager.restart', 'activity.view', 'machines.rename', 'machines.manage', 'servers.install', 'servers.remove_record',
    'settings_files.edit', 'members.manage'];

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
        // view then rewrites the address to match what is on screen.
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
    set('navSettings', '/settings');
  }

  // Machines of the selected org, for the sidebar. The old list stays
  // in place until the new one arrives (the view may be drawing from it); a failure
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

  // Switch to another organization: role, machines and links follow it. The view
  // redraws afterwards.
  async function switchOrg(slug) {
    const org = ctx.orgs.find(o => o.slug === slug);
    if (!org) throw new Error('Organization not found.');
    ctx.orgId = org.id;
    ctx.orgSlug = org.slug;
    ctx.role = org.role || 'viewer';
    ctx.machines = [];
    setMachine(null);
    closeFirewall();
    await loadMachines();
    setNavLinks();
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

  function openFirewall(mode, forceRefresh) {
    const machine = ctx.machine;
    if (!machine) return;
    document.getElementById('firewallMachineName').textContent = machine.name;
    document.getElementById('firewallStats').textContent = '';
    document.getElementById('firewallAddForm').style.display = (mode === 'add') ? 'block' : 'none';
    fwPanel().hidden = false;
    return refreshFirewall(forceRefresh !== false);
  }

  function closeFirewall() {
    const panel = fwPanel();
    if (panel) panel.hidden = true;
  }

  async function refreshFirewall(showFlash) {
    const machine = ctx.machine;
    if (!machine) return;
    const listEl = document.getElementById('firewallRules');
    listEl.innerHTML = '<div style="color:var(--text-muted);font-size:12px;padding:6px 0;">Loading…</div>';

    let rules;
    try {
      const data = await relay(machine.id, { action: 'firewall', firewall: { op: 'list' } });
      if (ctx.machine?.id !== machine.id) return;   // moved on while it loaded
      rules = Array.isArray(data?.rules) ? data.rules : [];
    } catch (err) {
      if (ctx.machine?.id !== machine.id) return;
      listEl.innerHTML = `<div style="color:var(--red-text);font-size:12px;">${escHtml(err.message)}</div>`;
      return;
    }

    const on = rules.filter(r => String(r.enabled).toLowerCase() === 'true').length;
    document.getElementById('firewallStats').textContent = `${rules.length} rule${rules.length === 1 ? '' : 's'} · ${on} enabled`;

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

  // ── Server Manager restart ──────────────────────────────────────────────────────
  async function rsmRestart() {
    if (!ctx.machine) throw new Error('No machine selected.');
    const data = await relay(ctx.machine.id, { action: 'system', system: { op: 'restart' } });
    showToast(data.message || 'RSM is restarting…', 'success', 5000);
  }

  window.RC_dashboard = {
    openFirewall, closeFirewall, rsmRestart,
    role: () => ctx.role,
    // What the caller may do here, as the backend reports it (Dev Mode shows everything).
    permissions: () => (RC.DEV_MODE ? DEV_PERMISSIONS : currentOrg()?.permissions ?? []),
    // data for the sidebar and pages
    orgSlug: () => ctx.orgSlug, orgId: () => ctx.orgId, orgs: () => ctx.orgs, machines: () => ctx.machines, machine: () => ctx.machine,
    setMachine, switchOrg, reloadMachines: loadMachines,
    defaultMachineSlug, setDefaultMachineSlug,
  };

  // ── DOM wiring ─────────────────────────────────────────────────────────────────
  document.getElementById('firewallRefresh')?.addEventListener('click', () => refreshFirewall(true));
  document.getElementById('firewallAddToggle')?.addEventListener('click', () => {
    const form = document.getElementById('firewallAddForm');
    form.style.display = form.style.display === 'none' ? 'block' : 'none';
  });
  document.getElementById('fwAddBtn')?.addEventListener('click', submitAddRule);
}());
