// Email alerts (each person's own) and webhooks (the owner's). Names come from the
// database, so everything is put on the page as text, never as markup.
(function () {
  'use strict';

  const CHOICES = [
    ['crashed', 'A server crashed'],
    ['failing', 'A server could not be started or keeps crashing'],
    ['pc', 'PC offline, and back online'],
    ['update', 'A game update failed'],
    ['backup', 'An automatic backup failed'],
  ];
  const DEFAULTS = ['crashed', 'failing', 'pc'];

  let org = null;
  let data = null;

  const $ = (id) => document.getElementById(id);

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
    return node;
  }
  const card = (...children) => el('div', { className: 'section-card' }, ...children);
  const heading = (text) => el('h2', { className: 'section-title', textContent: text });
  const para = (text, cls) => el('p', { className: cls || '', textContent: text });
  const button = (text, onclick, cls) =>
    el('button', { type: 'button', className: 'btn ' + (cls || 'btn-ghost'), textContent: text, onclick });
  const actions = (...buttons) => el('div', { className: 'al-actions' }, ...buttons);
  const check = (box, label) => el('label', { className: 'al-check' }, box, el('span', { textContent: label }));
  const field = (label, control) => el('label', { className: 'al-field' }, el('span', { textContent: label }), control);

  function message(text, kind) {
    const box = $('pageAlert');
    box.className = 'alert alert-' + (kind || 'error');
    box.textContent = text;
    box.style.display = 'flex';
    box.scrollIntoView({ block: 'nearest' });
  }

  // One request; a refusal is shown in the server's own words.
  async function call(path, method, body) {
    $('pageAlert').style.display = 'none';
    const res = await RC.apiFetch(path, { method: method || 'GET', body: body ? JSON.stringify(body) : undefined })
      .catch(() => null);
    const json = res ? await res.json().catch(() => ({})) : {};
    if (res && res.ok) return json;
    message(json.errors?.[0]?.message || json.error || 'That did not work. Try again in a moment.');
    return null;
  }

  // A button that cannot be pressed twice while its request runs.
  const once = (work) => async (event) => {
    const pressed = event.currentTarget;
    pressed.disabled = true;
    try { await work(); } finally { pressed.disabled = false; }
  };

  const base = () => `/api/orgs/${org.id}/alerts`;

  // Which alerts and which servers, for email or one webhook.
  function chooser(events, serverIds) {
    const boxes = CHOICES.map(([value, label]) => {
      const box = el('input', { type: 'checkbox', value, checked: events.includes(value) });
      return { box, row: check(box, label) };
    });
    const scope = el('select', { className: 'field-input' },
      el('option', { value: 'all', textContent: 'All servers' }),
      el('option', { value: 'some', textContent: 'Only some servers' }));
    scope.value = serverIds ? 'some' : 'all';
    const servers = data.servers.map((s) => {
      const box = el('input', { type: 'checkbox', value: s.id, checked: !!serverIds?.includes(s.id) });
      return { box, row: check(box, `${s.name} (${s.machineName})`) };
    });
    const list = el('div', { hidden: scope.value === 'all' }, ...servers.map((s) => s.row));
    scope.onchange = () => { list.hidden = scope.value === 'all'; };
    const picked = (items) => items.filter((i) => i.box.checked).map((i) => i.box.value);
    return {
      nodes: [...boxes.map((b) => b.row), field('Servers', scope), list],
      events: () => picked(boxes),
      serverIds: () => (scope.value === 'all' ? null : picked(servers)),
    };
  }

  function emailCard() {
    const mine = data.email;
    const on = mine.events.length > 0;
    const pick = chooser(on ? mine.events : DEFAULTS, mine.serverIds);
    const save = (events, done) => once(async () => {
      if (await call(`${base()}/email`, 'PUT', { events: events(), serverIds: pick.serverIds() })) {
        await load();
        message(done, 'success');
      }
    });
    return card(heading('Email me'),
      para(`Goes to ${mine.address}. Only you get these, and each person chooses their own.`, 'al-note'),
      mine.confirmed ? null : para('Confirm your email address in Account to get these.', 'al-bad'),
      para(on ? 'Email alerts are on.' : 'Email alerts are off. Choose what to hear about and turn them on.', on ? 'al-ok' : 'al-note'),
      mine.capped ? para('Alert email has reached its limit and has stopped until tomorrow. Webhooks carry on.', 'al-bad') : null,
      ...pick.nodes,
      para('Several things at once arrive in one email. No more than 10 emails a day.', 'al-note'),
      actions(
        button(on ? 'Save' : 'Turn on', save(() => pick.events(), 'Saved.'), 'btn-primary'),
        button('Send me a test', once(async () => {
          if (await call(`${base()}/email/test`, 'POST')) message(`A test was sent to ${mine.address}.`, 'success');
        })),
        on ? button('Turn off', save(() => [], 'Email alerts are off.')) : null));
  }

  function hookForm(holder, hook, address) {
    const name = el('input', { type: 'text', className: 'field-input', maxLength: 64, value: hook?.name || '' });
    const url = el('input', { type: 'url', className: 'field-input', maxLength: 500, value: address || '',
      placeholder: hook ? 'Leave empty to keep the address' : '' });
    const pick = chooser(hook?.events || DEFAULTS, hook?.serverIds || null);
    const save = once(async () => {
      const body = { name: name.value, events: pick.events(), serverIds: pick.serverIds() };
      if (url.value.trim()) body.url = url.value.trim();
      const got = await call(hook ? `${base()}/webhooks/${hook.id}` : `${base()}/webhooks`, hook ? 'PATCH' : 'POST', body);
      if (!got) return;
      await load();
      if (got.secret) showSecret(got.secret); else message('Saved.', 'success');
    });
    holder.replaceChildren(field('Name', name), field('Address', url), ...pick.nodes,
      actions(button('Save', save, 'btn-primary'), button('Cancel', () => holder.replaceChildren())));
    name.focus();
  }

  // The signing secret is only ever sent once.
  function showSecret(secret) {
    const box = card(heading('Signing secret'),
      para('Copy it now into the tool that receives these. It is not shown again.'),
      el('code', { className: 'al-secret', textContent: secret }),
      para('Each message is signed as the Standard Webhooks specification describes.', 'al-note'),
      actions(button('I have copied it', () => box.remove())));
    box.classList.add('al-wide');
    $('view').prepend(box);
    box.scrollIntoView();
  }

  function hookRow(hook) {
    const editor = el('div', {});
    const labels = `${hook.kind === 'discord' ? 'Discord' : 'Other (signed)'} · ${hook.events.length} alert${hook.events.length === 1 ? '' : 's'}`
      + ` · ${hook.serverIds ? `${hook.serverIds.length} server${hook.serverIds.length === 1 ? '' : 's'}` : 'all servers'}`;
    const status = hook.paused ? para(`Stopped. ${hook.lastError || ''} Edit and save it to start again.`, 'al-bad')
      : hook.lastError ? para(`Failed: ${hook.lastError}`, 'al-bad')
        : hook.lastSentAt ? para(`Last sent ${new Date(hook.lastSentAt).toLocaleString()}`, 'al-ok') : para('Nothing sent yet.', 'al-note');
    const remove = once(async () => {
      if (!window.confirm(`Remove the webhook "${hook.name}"?`)) return;
      if (await call(`${base()}/webhooks/${hook.id}`, 'DELETE')) await load();
    });
    return el('div', { className: 'al-hook' },
      el('strong', { textContent: hook.name }), para(`${labels} · ${hook.address}`, 'al-note'), status,
      actions(
        button('Send a test', once(async () => {
          const sent = await call(`${base()}/webhooks/${hook.id}/test`, 'POST');
          const failure = sent ? '' : $('pageAlert').textContent;
          await load();
          if (sent) message('Test sent.', 'success'); else message(failure);
        })),
        button('Edit', () => hookForm(editor, hook)),
        button('Remove', remove)),
      editor);
  }

  function webhookCard() {
    const address = el('input', { type: 'url', className: 'field-input', maxLength: 500, placeholder: 'https://discord.com/api/webhooks/…' });
    const adding = el('div', {});
    return card(heading('Webhooks (owner only)'),
      para('Send alerts to a Discord channel or to your own tool. No bot needed.', 'al-note'),
      ...data.webhooks.map(hookRow),
      field('Add one: paste the address', address),
      actions(button('Add', () => hookForm(adding, null, address.value.trim()), 'btn-primary')),
      adding,
      para('The address is a secret: it is stored encrypted and shown again only as its first part. Server and PC names are sent to it.', 'al-note'));
  }

  async function load() {
    const got = await call(base());
    if (!got) return;
    data = got;
    $('view').replaceChildren(emailCard(), ...(data.webhooks ? [webhookCard()] : []),
      para('Server alerts need Server Manager 1.12 or newer. PC offline works with any version.', 'al-note al-wide'));
  }

  initShell('orgs', async function (_user, orgSlug) {
    if (orgSlug) {
      $('navDashboard').href = '/' + orgSlug;
      $('navOrgs').href = '/' + orgSlug + '/orgs';
      $('navMachines').href = '/' + orgSlug + '/machines';
      $('navSettings').href = '/' + orgSlug + '/settings';
    }
    const got = await call('/api/orgs');
    if (!got) return;
    const here = location.pathname.split('/')[1];
    org = got.orgs.find((o) => o.slug === here);
    if (!org) { $('view').replaceChildren(para('Organization not found.')); return; }
    $('crumbOrg').textContent = org.name;
    if (!org.permissions.includes('servers.view')) {
      $('view').replaceChildren(card(para('Your role does not see game servers, so there are no alerts to choose.')));
      return;
    }
    await load();
  });
})();
