// dock.js — panels the user places freely: each has its own position, width and
// height on a 24-column grid, may leave space around it, and can share a space
// with others as tabs. Used by a server's page and a machine's overview. Wide
// windows only; narrower ones keep the stacked page.
//
// Public API: window.RC_dock.show(panels | null)
//   panels: [{ id, title, nodes?: [existing elements to hold] }]
//   Returns { id: host element } while docked, or null when the page should lay
//   itself out as usual (and any held elements have been put back).

(function () {
  'use strict';

  const KEY = 'rc_dock_v2:';
  const COLS = 24, MIN_W = 4, MIN_H = 3, MAX_Y = 400;
  const ROW = 40, GAP = 8, HEAD = 40;   // px; a row includes the gap under it
  const wide = window.matchMedia('(min-width: 1200px)');

  // ── Layout rules (no page needed) ─────────────────────────────────────────
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  function fit({ x, y, w, h }) {
    w = clamp(w, MIN_W, COLS);
    return { x: clamp(x, 0, COLS - w), y: clamp(y, 0, MAX_Y), w, h: clamp(h, MIN_H, MAX_Y) };
  }

  // `first` stays where it is; anything under it, or under a tile already moved,
  // goes down far enough. Nothing is ever pulled up, so gaps stay.
  function settle(tiles, first) {
    const placed = [first];
    const moved = new Map();
    for (const tile of tiles.filter(t => t !== first).sort((a, b) => a.y - b.y || a.x - b.x)) {
      const next = { ...tile };
      let hit;
      while ((hit = placed.find(other => overlaps(next, other)))) next.y = hit.y + hit.h;
      placed.push(next);
      moved.set(tile, next);
    }
    return tiles.map(tile => moved.get(tile) ?? tile);
  }

  // Panels `ids` of tile `from` join tile `into` as tabs.
  function group(tiles, from, ids, into) {
    return tiles.map((tile, i) => {
      if (i === into) return { ...tile, tabs: [...tile.tabs, ...ids], active: ids[0] };
      if (i !== from) return tile;
      const tabs = tile.tabs.filter(id => !ids.includes(id));
      return { ...tile, tabs, active: tabs.includes(tile.active) ? tile.active : tabs[0] };
    }).filter(tile => tile.tabs.length);
  }

  // One panel leaves a group for a place of its own.
  function ungroup(tiles, from, id, spot) {
    const own = { ...fit(spot), tabs: [id], active: id };
    const rest = tiles.map((tile, i) => {
      if (i !== from) return tile;
      const tabs = tile.tabs.filter(tab => tab !== id);
      return { ...tile, tabs, active: tile.active === id ? tabs[0] : tile.active };
    });
    return settle([...rest, own], own);
  }

  // The starting layouts, for whichever panels this role has.
  function arrange(ids) {
    const has = (id) => ids.includes(id);
    const spots = {};
    if (has('cpu')) {
      Object.assign(spots, { cpu: [0, 0, 5, 6], ram: [5, 0, 5, 6], network: [10, 0, 8, 6], drives: [18, 0, 6, 6], servers: [0, 6, 24, 8] });
      const lists = ['backups', 'history'].filter(has);
      const each = (has('log') ? 12 : 24) / lists.length;
      lists.forEach((id, i) => { spots[id] = [i * each, 14, each, 11]; });
      spots.log = [12, 14, 12, 11];
      spots.health = [0, 25, 24, 8];
    } else {
      const side = has('console') && (has('players') || has('quick'));
      Object.assign(spots, { figures: [0, 0, 16, 9], controls: [16, 0, 8, 9], console: [0, 9, side ? 16 : 24, 16] });
      if (has('console')) Object.assign(spots, { players: [16, 9, 8, has('quick') ? 7 : 16], quick: [16, has('players') ? 16 : 9, 8, has('players') ? 9 : 16] });
      else Object.assign(spots, { players: [0, 9, has('quick') ? 16 : 24, 10], quick: [has('players') ? 16 : 0, 9, has('players') ? 8 : 24, 10] });
      const top = has('console') ? 25 : has('players') || has('quick') ? 19 : 9;
      Object.assign(spots, { details: [0, top, 16, 10], issues: [16, top, 8, 10], usage: [0, top + 10, 24, 18] });
    }
    return ids.map((id) => {
      const [x, y, w, h] = spots[id];
      return { x, y, w, h, tabs: [id], active: id };
    });
  }

  // A saved layout is only used when it is sound and holds exactly these panels.
  function readLayout(text, ids) {
    try {
      const { tiles } = JSON.parse(text);
      const sound = tiles.every(t => [t.x, t.y, t.w, t.h].every(Number.isInteger)
        && t.tabs.length && t.tabs.includes(t.active));
      const saved = tiles.flatMap(t => t.tabs).sort().join();
      if (!sound || saved !== [...ids].sort().join()) return null;
      return tiles.map(t => ({ ...fit(t), tabs: [...t.tabs], active: t.active }));
    } catch {
      return null;   // missing or damaged: start from the default
    }
  }

  // A panel added to the site later: keep the arrangement saved without it and put
  // the newcomer underneath.
  function adopt(text, ids, added, height = 8) {
    if (!ids.includes(added)) return null;
    const tiles = readLayout(text, ids.filter(id => id !== added));
    if (!tiles) return null;
    const y = Math.max(0, ...tiles.map(t => t.y + t.h));
    return [...tiles, { ...fit({ x: 0, y, w: COLS, h: height }), tabs: [added], active: added }];
  }

  // ── The page ──────────────────────────────────────────────────────────────
  const root = document.getElementById('dock');
  const area = document.getElementById('dockArea');

  let tiles = [];
  let builtFor = '';
  let hosts = null;
  let titles = {};
  let boxes = new Map();   // first panel id in a tile → its element
  let moved = [];          // [element, the comment standing where it was]
  let drag = null;

  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const columnWidth = () => (area.clientWidth + GAP) / COLS;

  function position(node, { x, y, w, h }) {
    const column = columnWidth();
    Object.assign(node.style, {
      left: `${x * column}px`, top: `${y * ROW}px`,
      width: `${w * column - GAP}px`, height: `${h * ROW - GAP}px`,
    });
  }

  const setHeight = (list, extra = 0) => { area.style.height = `${(Math.max(0, ...list.map(t => t.y + t.h)) + extra) * ROW}px`; };

  function commit(next) {
    tiles = next;
    try { localStorage.setItem(KEY + builtFor, JSON.stringify({ tiles })); }
    catch { /* storage full or blocked: the layout is just not remembered */ }
    render();
  }

  // Builds the tile elements. Hosts are moved between them, never recreated.
  function render() {
    const focused = document.activeElement?.closest?.('.dk-tab')?.dataset.tab;
    boxes = new Map();
    const nodes = tiles.map((tile) => {
      const box = make('section', 'dk-tile');
      const head = make('div', 'dk-head');
      const body = make('div', 'dk-body');
      for (const id of tile.tabs) {
        const tab = make('button', `dk-tab${id === tile.active ? ' active' : ''}`, titles[id]);
        tab.type = 'button';
        tab.dataset.tab = id;
        tab.setAttribute('aria-pressed', String(id === tile.active));
        tab.title = 'Drag to move or group. Arrow keys move, Shift and arrows resize.';
        head.append(tab);
        hosts[id].hidden = id !== tile.active;
        body.append(hosts[id]);
      }
      box.append(head, body, ...['left', 'right', 'bottom', 'corner'].map(edge => {
        const handle = make('div', `dk-size dk-size-${edge}`);
        handle.dataset.edge = edge;
        return handle;
      }));
      position(box, tile);
      boxes.set(tile.tabs[0], box);
      return box;
    });
    area.replaceChildren(...nodes);
    setHeight(tiles);
    if (focused) area.querySelector(`[data-tab="${focused}"]`)?.focus({ preventScroll: true });
  }

  // Moves the existing elements to show a layout that is not yet the real one.
  function preview(list) {
    for (const tile of list) {
      const box = boxes.get(tile.tabs[0]);
      if (box) position(box, tile);
    }
    setHeight(list, 6);
  }

  const indexOfTab = (id) => tiles.findIndex(tile => tile.tabs.includes(id));
  const tileOf = (node) => {
    const box = node.closest('.dk-tile');
    return tiles.findIndex(tile => boxes.get(tile.tabs[0]) === box);
  };

  function onPointerDown(event) {
    if (event.button !== 0 || drag) return;
    const handle = event.target.closest('.dk-size');
    const head = event.target.closest('.dk-head');
    if (!handle && !head) return;
    const index = tileOf(event.target);
    if (index < 0) return;
    drag = {
      index, edge: handle?.dataset.edge ?? null, tab: event.target.closest('.dk-tab')?.dataset.tab ?? null,
      pointer: event.pointerId, x: event.clientX, y: event.clientY, top: area.getBoundingClientRect().top,
      started: false, result: null, ghost: null,
    };
    if (handle) event.preventDefault();
  }

  function onPointerMove(event) {
    if (!drag || event.pointerId !== drag.pointer) return;
    if (!drag.started) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
      drag.started = true;
      area.setPointerCapture(drag.pointer);
      area.classList.add('dk-dragging');
    }
    // Near the bottom or top of the window, the page scrolls along.
    const scroller = area.closest('.page-scroll');
    if (scroller) {
      const view = scroller.getBoundingClientRect();
      if (event.clientY > view.bottom - 40) scroller.scrollTop += 16;
      else if (event.clientY < view.top + 40) scroller.scrollTop -= 16;
    }
    const tile = tiles[drag.index];
    const areaBox = area.getBoundingClientRect();
    const column = columnWidth();
    const dx = Math.round((event.clientX - drag.x) / column);
    const dy = Math.round((event.clientY - drag.y + drag.top - areaBox.top) / ROW);

    if (drag.edge) {
      const next = { ...tile };
      if (drag.edge === 'left') {
        const x = clamp(tile.x + dx, 0, tile.x + tile.w - MIN_W);
        Object.assign(next, { x, w: tile.w + tile.x - x });
      }
      if (drag.edge === 'right' || drag.edge === 'corner') next.w = clamp(tile.w + dx, MIN_W, COLS - tile.x);
      if (drag.edge === 'bottom' || drag.edge === 'corner') next.h = clamp(tile.h + dy, MIN_H, MAX_Y);
      const list = tiles.map(t => (t === tile ? next : t));
      drag.result = settle(list, next);
      preview(drag.result);
      return;
    }

    // Over another panel's tab strip: join it. Otherwise: move there.
    const px = event.clientX - areaBox.left, py = event.clientY - areaBox.top;
    const into = tiles.findIndex((t, i) => i !== drag.index && px >= t.x * column && px < (t.x + t.w) * column - GAP
      && py >= t.y * ROW && py < t.y * ROW + HEAD);
    area.querySelector('.dk-target')?.classList.remove('dk-target');
    drag.ghost?.remove();
    const ids = drag.tab && tile.tabs.length > 1 ? [drag.tab] : tile.tabs;
    if (into >= 0) {
      boxes.get(tiles[into].tabs[0]).classList.add('dk-target');
      drag.result = group(tiles, drag.index, ids, into);
      preview(tiles);
      return;
    }
    if (ids.length === tile.tabs.length) {
      const next = { ...tile, ...fit({ ...tile, x: tile.x + dx, y: tile.y + dy }) };
      drag.result = settle(tiles.map(t => (t === tile ? next : t)), next);
      preview(drag.result);
      return;
    }
    const spot = fit({ x: Math.floor(px / column) - Math.floor(tile.w / 2), y: Math.floor(py / ROW), w: tile.w, h: tile.h });
    drag.result = ungroup(tiles, drag.index, drag.tab, spot);
    preview(tiles);
    drag.ghost = make('div', 'dk-ghost');
    position(drag.ghost, spot);
    area.append(drag.ghost);
  }

  function endDrag(event) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const { started, result, tab, edge } = drag;
    drag = null;
    area.classList.remove('dk-dragging');
    if (started) {
      // The click that follows a drag must not switch tabs.
      area.addEventListener('click', stopClick, { capture: true, once: true });
      setTimeout(() => area.removeEventListener('click', stopClick, true), 0);
      if (event.type === 'pointerup' && result) commit(result);
      else render();
    } else if (!edge && tab && event.type === 'pointerup') showTab(tab);
  }
  const stopClick = (event) => event.stopPropagation();

  function showTab(id) {
    const index = indexOfTab(id);
    if (index < 0 || tiles[index].active === id) return;
    commit(tiles.map((tile, i) => (i === index ? { ...tile, active: id } : tile)));
  }

  function onKeyDown(event) {
    const id = event.target.closest?.('.dk-tab')?.dataset.tab;
    if (!id) return;
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); return showTab(id); }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    const tile = tiles[indexOfTab(id)];
    const [x, y] = step;
    const next = { ...tile, ...fit(event.shiftKey ? { ...tile, w: clamp(tile.w + x, MIN_W, COLS - tile.x), h: tile.h + y } : { ...tile, x: tile.x + x, y: tile.y + y }) };
    commit(settle(tiles.map(t => (t === tile ? next : t)), next));
  }

  function stop() {
    for (const [node, mark] of moved) mark.replaceWith(node);
    moved = [];
    hosts = null;
    builtFor = '';
    tiles = [];
    drag = null;
    area.replaceChildren();
    root.hidden = true;
  }

  function show(panels) {
    if (!root) return null;
    if (!panels || !wide.matches) {
      if (hosts) stop();
      return null;
    }
    const ids = panels.map(panel => panel.id);
    if (hosts && builtFor === ids.join()) return hosts;
    if (hosts) stop();

    hosts = {};
    titles = {};
    for (const { id, title, nodes = [] } of panels) {
      const host = make('div', `dk-host dk-${id}`);
      titles[id] = title;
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
    let saved = null, older = null, beforeUsage = null;
    try {
      saved = localStorage.getItem(KEY + builtFor);
      older = localStorage.getItem(KEY + ids.filter(id => id !== 'health').join());
      beforeUsage = localStorage.getItem(KEY + ids.filter(id => id !== 'usage').join());
    } catch { /* storage blocked: start from the default */ }
    tiles = readLayout(saved, ids) ?? adopt(older, ids, 'health') ?? adopt(beforeUsage, ids, 'usage', 18) ?? arrange(ids);
    render();
    return hosts;
  }

  if (root) {
    area.addEventListener('pointerdown', onPointerDown);
    area.addEventListener('pointermove', onPointerMove);
    area.addEventListener('pointerup', endDrag);
    area.addEventListener('pointercancel', endDrag);
    area.addEventListener('keydown', onKeyDown);
    // Columns are a share of the width, so a resized window places them again.
    new ResizeObserver(() => { if (hosts && !drag) for (const tile of tiles) position(boxes.get(tile.tabs[0]), tile); }).observe(area);
    document.getElementById('dockReset').addEventListener('click', () => {
      if (!hosts) return;
      commit(arrange(builtFor.split(',')));
    });
  }

  window.RC_dock = { show, readLayout, adopt, arrange, settle, fit, group, ungroup, onWidthChange: (run) => wide.addEventListener('change', run) };
})();
