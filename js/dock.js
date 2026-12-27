// dock.js — the server page's panels, movable, resizable and groupable into tabs
// (Dockview, in js/vendor). Wide windows only; narrower ones keep the stacked page.
//
// Public API: window.RC_dock.show(panels | null)
//   panels: [{ id, title, nodes?: [existing elements to hold] }]
//   Returns { id: host element } while docked, or null when the page should lay
//   itself out as usual (and any held elements have been put back).

(function () {
  'use strict';

  const KEY = 'rc_dock_v1:';
  const wide = window.matchMedia('(min-width: 1200px)');

  // A saved layout is only used when it holds exactly these panels.
  function readLayout(text, ids) {
    try {
      const data = JSON.parse(text);
      const saved = Object.keys(data.panels).sort().join();
      return saved === [...ids].sort().join() ? data : null;
    } catch {
      return null;   // missing or damaged: start from the default
    }
  }

  const root = document.getElementById('dock');
  const area = document.getElementById('dockArea');

  let api = null;
  let builtFor = '';
  let hosts = null;
  let moved = [];   // [element, the comment standing where it was]
  let saveTimer = null;

  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (!api) return;
      try { localStorage.setItem(KEY + builtFor, JSON.stringify(api.toJSON())); }
      catch { /* storage full or blocked: the layout is just not remembered */ }
    }, 400);
  }

  // Figures and controls on top, the console with players and quick actions
  // beside it, then details and errors.
  function arrange(ids) {
    const has = (id) => ids.includes(id);
    const add = (id, direction, referencePanel) => {
      if (!has(id)) return;
      api.addPanel({ id, component: id, title: hosts[id].dataset.title, ...(direction ? { position: { direction, referencePanel } } : {}) });
    };
    const middle = has('console') ? 'console' : 'players';
    add('figures');
    add(middle, 'below', 'figures');
    add('details', 'below', middle);
    add('controls', 'right', 'figures');
    if (middle === 'console') add('players', 'right', 'console');
    add('quick', has('players') ? 'below' : 'right', has('players') ? 'players' : middle);
    add('issues', 'right', 'details');

    const third = Math.round(area.clientWidth / 3);
    const size = (id, dimensions) => api.getPanel(id)?.api.setSize(dimensions);
    for (const id of ['controls', 'issues', 'players']) size(id, { width: third });
    size('figures', { height: 350 });
    size('details', { height: 380 });
    size('players', { height: 260 });
  }

  function start(ids) {
    const { createDockview, themeAbyss } = window['dockview-core'];
    api = createDockview(area, {
      theme: themeAbyss,
      defaultRenderer: 'always',   // hidden tabs stay in the page, so updates reach them
      disableFloatingGroups: true,
      createComponent: ({ name }) => ({ element: hosts[name], init() {} }),
    });
    const layout = readLayout(localStorage.getItem(KEY + builtFor), ids);
    if (layout) {
      try { api.fromJSON(layout); }
      catch { api.clear(); arrange(ids); }
    } else arrange(ids);
    api.onDidLayoutChange(save);
  }

  function stop() {
    clearTimeout(saveTimer);
    api?.dispose();
    api = null;
    for (const [node, mark] of moved) mark.replaceWith(node);
    moved = [];
    hosts = null;
    builtFor = '';
    area.replaceChildren();
    root.hidden = true;
  }

  function show(panels) {
    if (!root) return null;
    if (!panels || !wide.matches || !window['dockview-core']) {
      if (api) stop();
      return null;
    }
    const ids = panels.map(panel => panel.id);
    if (api && builtFor === ids.join()) return hosts;
    if (api) stop();

    hosts = {};
    for (const { id, title, nodes = [] } of panels) {
      const host = document.createElement('div');
      host.className = `dk-host dk-${id}`;
      host.dataset.title = title;
      for (const node of nodes) {
        const mark = document.createComment('docked');
        node.replaceWith(mark);
        moved.push([node, mark]);
        host.append(node);
      }
      hosts[id] = host;
    }
    builtFor = ids.join();
    root.hidden = false;
    start(ids);
    return hosts;
  }

  if (root) {
    // Dockview closes a tab on Delete, Backspace or a middle click. These panels
    // cannot be opened again from anywhere, so none of those may reach it.
    const onTab = (event) => event.target.closest?.('.dv-tab');
    area.addEventListener('keydown', (event) => {
      if (['Delete', 'Backspace'].includes(event.key) && onTab(event)) event.stopImmediatePropagation();
    }, true);
    for (const type of ['pointerdown', 'mousedown', 'auxclick']) {
      area.addEventListener(type, (event) => {
        if (event.button === 1 && onTab(event)) { event.preventDefault(); event.stopImmediatePropagation(); }
      }, true);
    }
    document.getElementById('dockReset').addEventListener('click', () => {
      if (!api) return;
      clearTimeout(saveTimer);
      localStorage.removeItem(KEY + builtFor);
      api.clear();
      arrange(builtFor.split(','));
    });
  }

  window.RC_dock = { show, readLayout, onWidthChange: (run) => wide.addEventListener('change', run) };
})();
