// add-server.js — installs a new game server on a machine through the portal.
//
// Server Manager on that machine holds the game list, asks its own setup
// questions, downloads the files and sets the server up. This dialog only shows
// what it sends and sends the answers back. Closing it does not stop an install.
//
// Public API: window.RC_addServer.open(machine)

(function () {
  'use strict';

  const POLL_MS = 10_000;   // the API allows 300 requests per 15 minutes
  const toast = (message, type) => window.RC_showToast?.(message, type);

  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  }
  function button(className, label, run) {
    const node = el('button', className, label);
    node.type = 'button';
    node.addEventListener('click', run);
    return node;
  }

  const title = el('h2', '', 'Add a server');
  const notice = el('div', 'sf-notice');
  notice.setAttribute('role', 'status');
  const body = el('form', 'as-body');
  const install = button('btn btn-primary', 'Install', () => body.requestSubmit());
  const another = button('btn btn-ghost', 'Add another', () => chooseGame());
  const close = button('btn btn-ghost', 'Close', () => dialog.close());
  const dialog = el('dialog', 'sf-dialog as-dialog', title, notice, body, el('div', 'btn-row', install, another, close));
  dialog.setAttribute('aria-label', 'Add a server');
  document.body.append(dialog);

  let ctx = null;       // { machine, games, fields, defaults, game, watching }
  let timer = null;

  const url = (rest) => `/api/agent/${encodeURIComponent(ctx.machine.id)}/install${rest}`;

  async function request(path, options) {
    const res = await RC.apiFetch(path, options);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
    return json;
  }

  function say(text, tone) {
    notice.textContent = text;
    notice.className = tone ? `sf-notice ${tone}` : 'sf-notice';
  }

  function show({ form = [], canInstall = false, done = false }) {
    body.replaceChildren(...form);
    install.hidden = !canInstall;
    install.disabled = false;
    another.hidden = !done;
  }

  const running = (job) => job && (job.phase === 'download' || job.phase === 'setup');

  async function open(machine) {
    clearTimeout(timer);
    ctx = { machine, games: [], watching: false };
    const mine = ctx;
    title.textContent = `Add a server to ${machine.name}`;
    show({});
    say('Asking Server Manager…');
    if (!dialog.open) dialog.showModal();
    try {
      const data = await request(url('/games'));
      if (ctx !== mine) return;
      ctx.games = data.games ?? [];
      if (running(data.job)) return follow(data.job);
      chooseGame();
    } catch (err) {
      if (ctx === mine) say(err.message, 'is-error');
    }
  }

  function chooseGame() {
    if (!ctx.games.length) { show({}); return say('Server Manager offers no games to install.'); }
    say('Pick a game. It is downloaded and set up on that PC.');
    const pick = el('select', 'modal-input');
    pick.append(new Option('Choose a game…', ''), ...ctx.games.map(g => new Option(g.name, g.slug)));
    pick.setAttribute('aria-label', 'Game');
    pick.addEventListener('change', () => pick.value && describe(pick.value));
    const questions = el('div', 'as-fields');
    show({ form: [el('label', 'as-field', el('span', '', 'Game'), pick), questions] });
    pick.focus();
  }

  async function describe(game) {
    const mine = ctx;
    const questions = body.querySelector('.as-fields');
    mine.game = game;
    mine.fields = null;
    install.hidden = true;
    questions.replaceChildren();
    say('Loading its questions…');
    try {
      const data = await request(url(`/games/${encodeURIComponent(game)}`));
      if (ctx !== mine || mine.game !== game) return;
      mine.fields = data.fields ?? [];
      mine.defaults = data.defaults ?? {};
      questions.replaceChildren(...mine.fields.map(field => question(field, mine.defaults[field.id])));
      install.hidden = false;
      say('Change anything you like, or just press Install. A password left empty is chosen by Server Manager if the game needs one; you can see it there.');
    } catch (err) {
      if (ctx === mine) say(err.message, 'is-error');
    }
  }

  // One input for one of Server Manager's questions.
  function question(field, value) {
    const isSelect = field.type === 'select';
    const input = el(isSelect ? 'select' : 'input', field.type === 'checkbox' ? '' : 'modal-input');
    input.name = field.id;
    if (field.type === 'checkbox') {
      input.type = 'checkbox';
      input.checked = value === 'yes';
    } else {
      if (isSelect) input.append(...(field.options ?? []).map(o => new Option(o.label, o.value)));
      else {
        input.type = field.secret || field.generate || /pass|token/i.test(field.id) ? 'password' : 'text';
        input.maxLength = 200;
        input.autocomplete = input.type === 'password' ? 'new-password' : 'off';
        input.spellcheck = false;
      }
      input.value = value ?? '';
    }
    const label = field.type === 'checkbox'
      ? el('label', 'as-check', input, el('span', '', field.label))
      : el('label', 'as-field', el('span', '', field.label), input);
    return field.note ? el('div', 'as-question', label, el('small', 'dim', field.note)) : label;
  }

  body.addEventListener('submit', async (event) => {
    event.preventDefault();
    const mine = ctx;
    if (!mine.fields || install.hidden || install.disabled) return;
    const answers = Object.fromEntries(mine.fields.map((field) => {
      const input = body.elements.namedItem(field.id);
      return [field.id, field.type === 'checkbox' ? (input.checked ? 'yes' : '') : input.value];
    }));
    const name = String(answers.name || mine.defaults.name || '').trim();
    install.disabled = true;
    say('Starting…');
    try {
      const data = await request(url(''), { method: 'POST', body: JSON.stringify({ game: mine.game, name, answers }) });
      if (ctx === mine) follow(data.job);
    } catch (err) {
      if (ctx !== mine) return;
      install.disabled = false;   // the answers stay, to fix and try again
      say(err.message, 'is-error');
    }
  });

  // Shows where an install has got to and asks again until it ends.
  function follow(job) {
    if (!job) { show({ done: true }); return say('Server Manager has no record of the install. Look in Server Manager on that PC.', 'is-warn'); }
    const what = job.name || job.game;
    if (running(job)) {
      const bar = el('progress', 'as-progress');
      bar.max = 100;
      if (Number.isFinite(job.percent)) bar.value = job.percent;   // without a value it shows as working
      bar.setAttribute('aria-label', `Installing ${what}`);
      show({ form: [bar] });
      say(`${job.phase === 'setup' ? 'Setting up' : 'Downloading'} ${what}. ${job.message ?? ''} You can close this; the install carries on.`);
      clearTimeout(timer);
      timer = setTimeout(poll, POLL_MS);
      return;
    }
    show({ done: true });
    if (job.phase === 'failed') return say(`${what} was not installed. ${job.message ?? ''}`, 'is-error');
    const blocked = job.firewall && !job.firewall.success ? ` Windows Firewall was not opened: ${job.firewall.error}` : '';
    say(`${what} is installed. ${job.message ?? ''}${blocked}`, blocked ? 'is-warn' : '');
    toast(`${what} was added.`, 'success');
    window.RC_view?.refresh();
  }

  async function poll() {
    const mine = ctx;
    if (!dialog.open) return;   // reopening asks again
    try {
      const data = await request(url('/status'));
      if (ctx === mine) follow(data.job);
    } catch (err) {
      if (ctx !== mine) return;
      say(`${err.message} Trying again…`, 'is-warn');
      timer = setTimeout(poll, POLL_MS);
    }
  }

  dialog.addEventListener('close', () => {
    clearTimeout(timer);
    body.replaceChildren();   // typed passwords do not stay on the page
    ctx = null;
  });

  window.RC_addServer = { open };
}());
