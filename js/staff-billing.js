// staff-billing.js — the Billing tab of the staff pages. Every save asks for the
// password again; the backend enforces that and the permissions.

(function () {
  'use strict';

  const byId = (id) => document.getElementById(id);
  const PLAN_FIELDS = [
    ['monthly', 'Per month ($)'], ['yearly', 'Per year ($)'], ['machines', 'PCs'],
    ['members', 'People'], ['historyDays', 'History (days)'],
  ];
  const PRICES = ['monthly', 'yearly'];
  let tools = null;   // { api, note, canManage }

  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  }

  function input(type, value, label) {
    const node = el('input', 'field-input');
    node.type = type;
    node.setAttribute('aria-label', label);
    if (type === 'checkbox') { node.className = ''; node.checked = Boolean(value); }
    else node.value = value ?? '';
    node.disabled = !tools.canManage;
    return node;
  }

  async function save(path, body, done) {
    const password = byId('billPassword').value;
    if (!password) { tools.note('warn', 'Enter your password to save.'); byId('billPassword').focus(); return; }
    try {
      await tools.api(`/api/staff/billing${path}`, { method: 'PUT', body: JSON.stringify({ ...body, password }) });
      await load(tools);
      tools.note('success', done);
    } catch (err) {
      tools.note('error', err.message);
    }
  }

  function planRow(id, plan) {
    const inputs = {};
    const cells = PLAN_FIELDS.map(([key, label]) => {
      const price = PRICES.includes(key);
      const node = input('number', price ? plan[key] / 100 : plan[key], `${plan.name}: ${label}`);
      node.min = price ? '0' : '1';
      node.step = price ? '0.01' : '1';
      if (price && id === 'free') node.disabled = true;
      inputs[key] = node;
      return el('td', '', node);
    });
    inputs.scheduledRestarts = input('checkbox', plan.scheduledRestarts, `${plan.name}: set daily restarts from the website`);
    const read = () => ({
      ...Object.fromEntries(PLAN_FIELDS.map(([key]) =>
        [key, PRICES.includes(key) ? Math.round(Number(inputs[key].value) * 100) : Number(inputs[key].value)])),
      scheduledRestarts: inputs.scheduledRestarts.checked,
    });
    return { row: el('tr', '', el('th', '', plan.name), ...cells, el('td', '', inputs.scheduledRestarts)), read };
  }

  function draw(data) {
    byId('billState').textContent = data.enabled
      ? 'Paid plans are ON. Owners can see prices, and limits apply from the date below.'
      : 'Paid plans are OFF. Nobody sees a price or has a limit.';
    byId('billProvider').textContent = data.paymentsConnected
      ? 'A payment company is connected.'
      : 'No payment company is connected yet, so nobody can pay.';
    byId('billEnabled').checked = data.enabled;
    byId('billFrom').value = data.limitsFrom ?? '';

    const rows = Object.entries(data.plans).map(([id, plan]) => [id, planRow(id, plan)]);
    byId('billPlanRows').replaceChildren(...rows.map(([, r]) => r.row));
    byId('billSavePlans').onclick = () => save('/plans',
      { plans: Object.fromEntries(rows.map(([id, r]) => [id, r.read()])) }, 'Plans saved.');

    byId('billOrgRows').replaceChildren(...(data.organizations.length
      ? data.organizations.map(o => el('tr', '', ...[o.name, o.slug, data.plans[o.plan].name,
        o.status === 'comped' ? 'Given free' : o.status].map(text => el('td', '', text))))
      : [el('tr', '', Object.assign(el('td', 'st-empty', 'No organization has a paid plan.'), { colSpan: 4 }))]));
  }

  async function load(given) {
    tools = given;
    for (const node of document.querySelectorAll('#panel-billing [data-manage]')) node.hidden = !tools.canManage;
    for (const id of ['billEnabled', 'billFrom']) byId(id).disabled = !tools.canManage;
    try { draw(await tools.api('/api/staff/billing')); }
    catch (err) { tools.note('error', err.message); }
  }

  byId('billSwitchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const enabled = byId('billEnabled').checked;
    save('/settings', { enabled, limitsFrom: byId('billFrom').value || null }, enabled ? 'Saved. Paid plans are on.' : 'Saved. Paid plans are off.');
  });
  byId('billGrantForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const slug = byId('billSlug').value.trim().toLowerCase();
    if (slug) save(`/orgs/${encodeURIComponent(slug)}`, { plan: byId('billPlan').value }, 'Plan saved.');
  });

  window.RC_staffBilling = { load };
}());
