// Roles on the Organization page: the owner's role list and editor, one member's role
// and extra permissions, and who changed what. The backend enforces every rule; this
// only offers what it will accept. Names are always put in as text, never as HTML.

(function () {
  'use strict';

  let org = null;          // the organization on screen (orgs.html's _selectedOrg)
  let data = null;         // { roles, permissions, positions, floor }
  let reload = async () => {};

  const POSITION_NAMES = {
    below_moderator: 'Above Viewer, below Moderator',
    below_admin: 'Above Moderator, below Admin',
    above_admin: 'Above Admin, below Owner',
  };
  const ACTIONS = {
    'member.role_changed': 'changed the role of', 'member.permissions_changed': 'changed the permissions of',
    'member.removed': 'removed', 'member.left': 'left the organization', 'role.created': 'created the role',
    'role.changed': 'changed the role', 'role.reset': 'put back the role', 'role.deleted': 'deleted the role',
    'invite.sent': 'invited someone', 'invite.accepted': 'accepted an invitation', 'org.ownership_transferred': 'handed the organization to',
  };

  function el(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
      else if (value !== false && value !== null && value !== undefined) node.setAttribute(name, value === true ? '' : value);
    }
    node.append(...children.filter((child) => child !== null && child !== undefined && child !== false));
    return node;
  }

  const has = (permission) => org?.permissions.includes(permission);
  const isOwner = () => org?.role === 'owner';
  const roleByKey = (key) => data?.roles.find((role) => role.key === key);
  const roleOfMember = (member) => roleByKey(member.custom_role_id ?? member.role);
  const labelOf = (key) => data?.permissions.find((permission) => permission.key === key)?.label ?? key;

  async function request(path, method = 'GET', body) {
    const res = await RC.apiFetch(`/api/orgs/${org.id}${path}`, { method, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? 'That did not work.');
    return json;
  }

  // Loads the roles for an organization. Only people who manage members need them.
  async function load(selected, onChange) {
    org = selected;
    reload = onChange;
    data = null;
    if (!has('members.manage')) return;
    try { data = await request('/roles'); } catch { /* the page still shows, without the editors */ }
  }

  function canChange(member) {
    if (!data || member.role === 'owner') return false;
    if (isOwner() || has('members.manage_peers')) return true;
    return org.rank > (roleOfMember(member)?.rank ?? Infinity);
  }

  const assignable = () => (data?.roles ?? []).filter((role) => role.assignable);

  // ── Dialog frame ──────────────────────────────────────────────────────────
  // A native <dialog>: it keeps focus inside and closes with Escape.
  function openDialog(title, subtitle, body, buttons) {
    const problem = el('div', { class: 'alert alert-error', role: 'alert', hidden: true });
    const dialog = el('dialog', { class: 'modal-card role-dialog', 'aria-label': title });
    const run = (button, work) => async () => {
      problem.hidden = true;
      button.disabled = true;
      try {
        await work();
        dialog.close();
        await reload();
      } catch (err) {
        problem.textContent = err.message;
        problem.hidden = false;
        button.disabled = false;
      }
    };
    const actions = el('div', { class: 'modal-actions' });
    for (const { label, work, className = 'btn btn-primary' } of buttons) {
      const button = el('button', { type: 'button', class: className }, label);
      button.addEventListener('click', run(button, work));
      actions.append(button);
    }
    actions.append(el('button', { type: 'button', class: 'btn btn-ghost', onclick: () => dialog.close() }, 'Cancel'));
    dialog.append(el('div', { class: 'modal-title' }, title), el('div', { class: 'modal-sub' }, subtitle), body, problem, actions);
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
  }

  const checkbox = (checked, disabled, label) => {
    const box = el('input', { type: 'checkbox', 'aria-label': label, disabled });
    box.checked = checked;
    return box;
  };

  // ── Which PCs and servers someone reaches ─────────────────────────────────
  // `current` is null for everything, or a list of { machineId, rsmId } where a
  // null rsmId means the whole PC. Only what the reader reaches is offered.
  function accessPicker(current, name) {
    const limitedReader = Boolean(org.limited);
    const radio = (checked, text) => {
      const input = el('input', { type: 'radio', name });
      input.checked = checked;
      return { input, node: el('label', { class: 'access-option' }, input, el('span', {}, text)) };
    };
    const startLimited = current !== null || limitedReader;
    const everything = radio(!startLimited, 'Every PC and server, including ones added later');
    const picked = radio(startLimited, 'Only the ones I pick');
    const holds = (machineId, rsmId) => Boolean(current?.some((a) => a.machineId === machineId && a.rsmId === rsmId));

    const pcs = (org.machines ?? []).map((machine) => {
      const whole = checkbox(holds(machine.id, null), Boolean(machine.partial), `${machine.name}, the whole PC`);
      const servers = (org.servers ?? []).filter((server) => server.machine_id === machine.id && server.rsm_id)
        .map((server) => ({ rsmId: server.rsm_id, name: server.name, box: checkbox(holds(machine.id, server.rsm_id), false, server.name) }));
      const draw = () => servers.forEach((server) => {
        server.box.disabled = whole.checked;
        if (whole.checked) server.box.checked = true;
      });
      whole.addEventListener('change', () => {
        if (!whole.checked) servers.forEach((server) => { server.box.checked = false; });
        draw();
      });
      draw();
      return { machine, whole, servers };
    });

    const tree = el('div', { class: 'access-tree' }, ...pcs.map(({ machine, whole, servers }) => el('div', {},
      el('label', { class: 'access-option' }, whole, el('span', {}, machine.name, ' ',
        el('span', { class: 'row-note' }, machine.partial ? 'you have only some of its servers' : 'the whole PC, including servers added later'))),
      ...servers.map((server) => el('label', { class: 'access-option access-server' }, server.box, el('span', {}, server.name))))));
    if (!pcs.length) tree.append(el('div', { class: 'row-note' }, 'No PCs yet.'));
    const note = el('div', { class: 'row-note' },
      'Ticking single servers does not give the PC itself: its health, firewall and adding servers stay hidden.');

    const show = () => { tree.hidden = note.hidden = !picked.input.checked; };
    for (const { input } of [everything, picked]) input.addEventListener('change', show);
    show();

    return {
      node: el('div', { class: 'access-picker' }, el('div', { class: 'field-label' }, 'Access'),
        !limitedReader && everything.node, picked.node, tree, note),
      value: () => (everything.input.checked && !limitedReader ? null : pcs.flatMap(({ machine, whole, servers }) => (whole.checked
        ? [{ machineId: machine.id, rsmId: null }]
        : servers.filter((server) => server.box.checked).map((server) => ({ machineId: machine.id, rsmId: server.rsmId }))))),
    };
  }

  // The same list in a different order is not a change.
  const accessKey = (access) => (access === null ? 'all' : access.map((a) => `${a.machineId}/${a.rsmId ?? ''}`).sort().join());

  // What the people list says beside someone who is limited.
  function accessNote(member) {
    const access = member.access;
    if (!access) return '';
    const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const pcs = access.filter((a) => a.rsmId === null).length;
    const servers = access.length - pcs;
    return [pcs && count(pcs, 'PC'), servers && count(servers, 'server')].filter(Boolean).join(' and ') || 'No PCs';
  }

  // ── One member's role, access and extra permissions ───────────────────────
  function openMember(member) {
    const current = roleOfMember(member);
    const choices = assignable();
    if (current && !choices.includes(current)) choices.unshift(current);
    const select = el('select', { class: 'field-input', id: 'memberRole' },
      ...choices.map((role) => el('option', { value: role.key, selected: role === current }, role.name)));
    const list = el('div', { class: 'permission-list' });
    const boxes = new Map();

    function drawExtras() {
      const role = roleByKey(select.value);
      boxes.clear();
      const offered = data.permissions.filter((permission) => role.receivable.includes(permission.key) && !role.permissions.includes(permission.key));
      list.replaceChildren(...offered.map((permission) => {
        const why = !permission.yours ? 'You do not have this yourself.'
          : permission.sensitive && !has('permissions.grant_sensitive') ? 'Only the owner can grant this.' : null;
        const box = checkbox(member.extra_permissions?.includes(permission.key) ?? false, Boolean(why), permission.label);
        boxes.set(permission.key, box);
        return el('label', { class: 'permission-extra' }, box, el('span', {}, permission.label,
          permission.sensitive && el('span', { class: 'permission-sensitive' }, ' Sensitive'),
          why && el('span', { class: 'row-note permission-why' }, why)));
      }));
      if (!offered.length) list.append(el('div', { class: 'row-note' }, 'This role has nothing more it can be given.'));
    }
    select.addEventListener('change', drawExtras);
    drawExtras();
    const access = accessPicker(member.access ?? null, 'memberAccess');

    openDialog(member.username, 'Their role says what they can do. Access says where.',
      el('div', {},
        el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'memberRole' }, 'Role'), select),
        access.node,
        el('div', { class: 'field-label' }, 'Extra permissions'), list),
      [{
        label: 'Save',
        work: async () => {
          if (select.value !== current?.key) await request(`/members/${member.user_id}`, 'PATCH', { role: select.value });
          const wanted = [...boxes].filter(([, box]) => box.checked).map(([key]) => key);
          // Extras the new role already includes, or cannot receive, are gone with the change.
          const before = (member.extra_permissions ?? []).filter((key) => boxes.has(key));
          if (wanted.length !== before.length || wanted.some((key) => !before.includes(key))) {
            await request(`/members/${member.user_id}/permissions`, 'PUT', { permissions: wanted });
          }
          const reach = access.value();
          if (accessKey(reach) !== accessKey(member.access ?? null)) {
            await request(`/members/${member.user_id}/access`, 'PUT', { access: reach });
          }
        },
      }]);
  }

  // ── The role editor (owner) ───────────────────────────────────────────────
  function openRole(role) {
    const isNew = !role;
    const custom = isNew || !role.builtIn;
    const name = el('input', { class: 'field-input', id: 'roleName', maxlength: 32, value: role?.name ?? '', autocomplete: 'off' });
    const currentPosition = Object.keys(data.positions).find((key) => data.positions[key] === role?.rank) ?? 'below_admin';
    const position = el('select', { class: 'field-input', id: 'rolePosition' },
      ...Object.keys(data.positions).map((key) => el('option', { value: key, selected: key === currentPosition }, POSITION_NAMES[key])));
    const rows = data.permissions.map((permission) => ({
      permission,
      has: checkbox(permission.always || (role?.permissions.includes(permission.key) ?? false), false, `${permission.label}: has it`),
      may: checkbox(role?.receivable.includes(permission.key) ?? false, false, `${permission.label}: may be given it`),
    }));

    // Sensitive permissions are not offered to a role at or below Moderator.
    function lock() {
      const rank = custom ? data.positions[position.value] : role.rank;
      for (const row of rows) {
        const tooLow = row.permission.sensitive && rank <= data.floor;
        row.has.disabled = tooLow || row.permission.always;
        row.may.disabled = tooLow || row.permission.always;
        if (tooLow) { row.has.checked = false; row.may.checked = false; }
      }
    }
    position.addEventListener('change', lock);
    lock();

    const table = el('table', { class: 'permission-table' },
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Permission'), el('th', { scope: 'col' }, 'Has'), el('th', { scope: 'col' }, 'May be given'))),
      el('tbody', {}, ...rows.map((row) => el('tr', {},
        el('th', { scope: 'row' }, row.permission.label, row.permission.sensitive && el('span', { class: 'permission-sensitive' }, ' Sensitive')),
        el('td', {}, row.has), el('td', {}, row.may)))));

    const values = () => ({
      permissions: rows.filter((row) => row.has.checked).map((row) => row.permission.key),
      receivable: rows.filter((row) => row.may.checked).map((row) => row.permission.key),
      ...(custom ? { name: name.value.trim(), position: position.value } : {}),
    });
    const buttons = [{ label: isNew ? 'Create role' : 'Save', work: () => (isNew ? request('/roles', 'POST', values()) : request(`/roles/${role.key}`, 'PATCH', values())) }];
    if (role && (!role.builtIn || role.changed)) {
      buttons.push({
        label: role.builtIn ? 'Put back to default' : 'Delete role',
        className: 'btn btn-ghost is-warn',
        work: () => request(`/roles/${role.key}`, 'DELETE'),
      });
    }

    openDialog(isNew ? 'New role' : role.name,
      '“Has” is what everyone in the role can do. “May be given” is what one person in it can be granted on top.',
      el('div', {},
        custom && el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'roleName' }, 'Name'), name),
        custom && el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'rolePosition' }, 'Rank'), position),
        el('div', { class: 'permission-scroll' }, table)),
      buttons);
  }

  // ── Cards for the owner ───────────────────────────────────────────────────
  function mount(container) {
    if (!container || !data || !isOwner()) return;
    const header = (title, button) => el('div', { class: 'member-list-header' }, el('span', { class: 'sb-label' }, title), button);

    const roleRows = data.roles.map((role) => el('div', { class: 'member-row' },
      el('span', { class: 'member-username' }, role.name),
      el('span', { class: 'row-note' }, `${role.members} ${role.members === 1 ? 'person' : 'people'}`),
      el('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': `Edit ${role.name}`, onclick: () => openRole(role) }, 'Edit')));

    const history = el('div', { class: 'member-list', 'aria-live': 'polite' });
    const show = el('button', { type: 'button', class: 'btn btn-ghost btn-sm' }, 'Show');
    show.addEventListener('click', async () => {
      show.disabled = true;
      try {
        const { activity } = await request('/permission-activity');
        history.replaceChildren(...activity.map(activityRow));
        if (!activity.length) history.append(el('div', { class: 'row-note' }, 'Nothing has been changed yet.'));
        show.hidden = true;
      } catch (err) {
        history.replaceChildren(el('div', { class: 'row-note' }, err.message));
        show.disabled = false;
      }
    });

    container.replaceChildren(
      el('div', { class: 'section-card' },
        header('Roles', el('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => openRole(null) }, '+ New role')),
        el('div', { class: 'row-note' }, 'The owner can do everything and cannot be changed.'),
        el('div', { class: 'member-list' }, ...roleRows)),
      el('div', { class: 'section-card' }, header('Role and permission changes', show), history));
  }

  function activityRow(entry) {
    const details = entry.details ?? {};
    const subject = entry.member && entry.action !== 'member.left' && entry.action !== 'invite.accepted' ? entry.member : details.name ?? '';
    let extra = '';
    if (entry.action === 'member.role_changed') extra = `: ${details.from} to ${details.to}`;
    if (entry.action === 'member.permissions_changed') {
      extra = [...(details.added ?? []).map((key) => `+ ${labelOf(key)}`), ...(details.removed ?? []).map((key) => `− ${labelOf(key)}`)].join(', ');
      if (extra) extra = `: ${extra}`;
    }
    return el('div', { class: 'member-row activity-row' },
      el('span', { class: 'member-username' }, `${entry.by ?? 'Someone'} ${ACTIONS[entry.action] ?? entry.action} ${subject}${extra}`.trim()),
      el('time', { class: 'row-note', datetime: entry.created_at }, new Date(entry.created_at).toLocaleString()));
  }

  window.RC_orgRoles = { accessPicker, accessNote, load, mount, openMember, canChange, assignable };
}());
