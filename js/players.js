// players.js — who is on a server, and one player's window. Server Manager asks
// the game; names and values come from players, so they go in as text only.
//
// Public API: window.RC_players.sync(context | null), called on every redraw.
// context: { key, serverId, online, relay, canOpen, deny }

(function () {
  'use strict';

  const panel = document.getElementById('playersPanel');
  if (!panel) return;

  const POLL_MS = 30_000;   // some games print each question in their console
  const toast = (message, type) => window.RC_showToast?.(message, type);

  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children.filter(child => child !== null && child !== undefined && child !== false));
    return node;
  }
  function button(className, label, run) {
    const node = el('button', className, label);
    node.type = 'button';
    node.addEventListener('click', run);
    return node;
  }
  const note = (text) => el('p', 'dim', text);
  const fact = (name, value) => el('div', 'pl-fact', el('span', '', name), el('span', '', String(value)));

  // ── The list ──────────────────────────────────────────────────────────────
  const title = el('div', 'card-title', 'Players');
  const refresh = button('btn btn-ghost', '⟳', () => load());
  refresh.setAttribute('aria-label', 'Refresh players');
  const status = el('div', 'dim');
  status.setAttribute('role', 'status');
  const list = el('ul', 'pl-list');
  panel.append(el('div', 'pl-head', title, refresh), status, list);

  let ctx = null;
  let drawn = '';     // the list on screen, so an unchanged answer keeps focus and scroll
  let asking = null;

  function say(text) {
    status.textContent = text;
    status.hidden = !text;
  }
  function paint(players) {
    title.textContent = players.length ? `Players (${players.length})` : 'Players';
    const now = JSON.stringify([players, ctx?.canOpen]);
    if (now === drawn) return;
    drawn = now;
    list.replaceChildren(...players.map(player => {
      const row = button(ctx.canOpen ? 'pl-row' : 'pl-row is-locked', '', () => (ctx.canOpen ? open(player) : ctx.deny()));
      const initial = el('i', '', [...player.name][0]?.toUpperCase() ?? '?');
      initial.setAttribute('aria-hidden', 'true');
      row.append(initial, el('span', '', player.name));
      return el('li', '', row);
    }));
  }

  async function load() {
    if (!ctx) return;
    if (!ctx.online) { paint([]); return say('The server is not running.'); }
    if (asking === ctx.key) return;
    const key = ctx.key;
    asking = key;
    try {
      const data = await ctx.relay({ action: 'player-list', gameServer: ctx.serverId });
      if (ctx?.key !== key || !ctx.online) return;
      paint(data.supported ? data.players : []);
      say(!data.supported ? data.note ?? 'This game does not give player names.' : data.players.length ? '' : 'Nobody is connected.');
    } catch (err) {
      if (ctx?.key !== key) return;
      paint([]);
      say(err.message);
    } finally {
      if (asking === key) asking = null;
    }
  }

  setInterval(() => { if (!document.hidden) load(); }, POLL_MS);

  // ── One player ────────────────────────────────────────────────────────────
  const heading = el('h2');
  const close = button('btn btn-ghost', '✕', () => dialog.close());
  close.setAttribute('aria-label', 'Close');
  const body = el('div');
  const said = el('p', 'pl-said');   // inside the window: a toast would sit behind it
  said.setAttribute('role', 'status');
  const dialog = el('dialog', 'pl-dialog', el('div', 'pl-head', heading, close), body, said);
  document.body.append(dialog);

  let shown = null;   // { key, serverId, relay, playerId }

  const ask = (who, extra) => who.relay({ gameServer: who.serverId, playerId: who.playerId, ...extra });

  function open(player) {
    shown = { key: ctx.key, serverId: ctx.serverId, relay: ctx.relay, playerId: player.id };
    heading.textContent = player.name;
    said.textContent = '';
    body.replaceChildren(note('Asking Server Manager…'));
    dialog.showModal();
    fill(shown);
  }

  async function fill(who, tab) {
    try {
      const detail = await ask(who, { action: 'player-detail' });
      if (shown !== who) return;
      body.replaceChildren(columns(who, detail, tab));
    } catch (err) {
      if (shown === who) body.replaceChildren(note(err.message));
    }
  }

  function columns(who, { info, inventory, actions }, tab = inventory ? 'inventory' : 'actions') {
    const facts = el('div', 'pl-scroll', ...info.map(row => fact(row.label, row.value)));
    if (!info.length) facts.append(note('The game told us nothing about this player.'));

    const carried = inventory && el('div', 'pl-scroll', ...inventory.map(row => fact(row.item, `×${row.count}`)));
    if (inventory && !inventory.length) carried.append(note('Carrying nothing.'));

    const deeds = el('div', 'pl-scroll pl-actions', ...actions.map(action => actionButton(who, action)));
    if (!actions.length) deeds.append(note('No actions are known for this game.'));

    const right = el('div');
    if (!inventory) right.append(el('div', 'card-title', 'Actions'), deeds);
    else {
      const panes = { inventory: carried, actions: deeds };
      const tabs = Object.keys(panes).map(name => {
        const node = button('al-tab', name === 'inventory' ? 'Inventory' : 'Actions', () => choose(name));
        node.dataset.tab = name;
        return node;
      });
      const choose = (chosen) => {
        for (const node of tabs) node.setAttribute('aria-pressed', String(node.dataset.tab === chosen));
        for (const [name, pane] of Object.entries(panes)) pane.hidden = name !== chosen;
      };
      choose(tab);
      right.append(el('div', 'pl-tabs', ...tabs), carried, deeds);
    }
    return el('div', 'pl-columns', el('div', '', el('div', 'card-title', 'Connection info'), facts), right);
  }

  // A dangerous action is pressed twice. One that needs typing opens its fields
  // first and is sent from there.
  function actionButton(who, { label, inputs, danger }) {
    const style = danger ? 'qa-item qa-danger' : 'qa-item';
    let armed = false;
    const node = button(style, inputs.length ? `${label}…` : label, () => {
      if (inputs.length) return showFields();
      if (danger && !armed) { armed = true; node.textContent = `Confirm ${label}?`; return; }
      send(who, label, {}, node);
    });
    node.addEventListener('blur', () => {
      if (!armed) return;
      armed = false;
      node.textContent = label;
    });

    function showFields() {
      const fields = inputs.map(name => {
        const input = el('input', 'modal-input');
        Object.assign(input, { type: 'text', name, required: true, maxLength: 200, placeholder: name });
        input.setAttribute('aria-label', `${label}: ${name}`);
        return input;
      });
      const go = el('button', danger ? 'qa-item qa-danger' : 'qa-item', danger ? `Confirm ${label}` : `Send ${label}`);
      go.type = 'submit';
      const form = el('form', 'pl-fields', ...fields, go);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        send(who, label, Object.fromEntries(fields.map(input => [input.name, input.value])), go);
      });
      node.replaceWith(form);
      fields[0].focus();
    }
    return node;
  }

  async function send(who, label, inputs, control) {
    control.disabled = true;
    said.textContent = `Sending ${label}…`;
    const tell = (message, type) => {
      if (shown !== who) return toast(message, type);
      said.textContent = message;
      said.classList.toggle('is-error', type === 'error');
    };
    try {
      // An action's number is its place in the list, so ask again just before.
      const now = await ask(who, { action: 'player-detail' });
      const action = now.actions.find(item => item.label === label);
      if (!action) throw new Error('That action is not available for this player any more.');
      const result = await ask(who, { action: 'player-action', actionId: action.id, inputs });
      tell(result.output || `${label} sent.`, 'success');
      if (shown === who) fill(who, 'actions');
      load();
    } catch (err) {
      tell(err.message, 'error');
      control.disabled = false;
    }
  }

  dialog.addEventListener('close', () => { shown = null; });

  window.RC_players = {
    sync(next) {
      const changed = next?.key !== ctx?.key || next?.online !== ctx?.online;
      ctx = next;
      panel.hidden = !ctx;
      if (shown && shown.key !== ctx?.key) dialog.close();
      if (!changed) return;
      drawn = '';
      list.replaceChildren();
      title.textContent = 'Players';
      say(ctx ? 'Asking Server Manager…' : '');
      load();
    },
  };
})();
