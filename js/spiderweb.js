/* spiderweb.js — Ronin Citadel spider web navigation */

const NS = 'http://www.w3.org/2000/svg';

// ══════════════════════════════════════════════════════════════════════════════
// CONFIGURATION
// ══════════════════════════════════════════════════════════════════════════════
const CFG = {
  rings:          8,
  maxStrandGap:   22.5, // degrees: the web is filled with strands no further apart than this
  nodeRingFactor: 0.72,
  nodeR:          11,
  labelPad:       70,
  sagFactor:      0.92,
  ringJitter: [1, 0.96, 1.03, 0.98, 1.02, 0.97, 1.01, 0.99, 1.0],

  ambientColor:        '#3a0c032e',
  ambientWidth:        80,
  ambientRadiusFactor: 0.80,

  glowBlur:     5,
  glowRingBlur: 3,

  strandMainColor:   '#ff2a007a',
  strandMainWidth:   1.75,
  strandMainOpacity: 0.95,

  strandSecColor:     '#d8240072',
  strandSecWidth:     1.1,
  strandSecOpacity:   0.8,
  strandSecStartRing: 2,

  ringColorOuter:  '#ff1e0096',
  ringColorInner:  '#ff1e0080',
  ringWidthOuter:  1.75,
  ringWidthInner:  1.1,
  ringOpacityBase: 0.4,
  ringOpacityRange: 0.6,

  secSegOpacityFactor: 0.8,
  secSegWidth:         0.9,

  nodeFill:         '#040c0d',
  nodeStrokeWidth:  2,
  nodeDefaultColor: '#00e5ff',
  nodeLockedColor:  '#5a5a5a',   // nodes the user's role cannot use (still shown, click explains why)
  innerDotR:        3,
  innerDotOpacity:  0.65,

  glowRingR:     22,
  glowRingWidth: 1.5,

  labelColor:          '#cccccc',
  labelFontSize:       '11.5',
  labelFont:           'Segoe UI, system-ui, sans-serif',
  labelFontWeight:     '500',
  labelOffsetBelow:    27,
  labelOffsetAbove:    17,
  labelSidePad:        10,
  labelSideVertOffset: 4,

  hubR:             6,
  hubColor:         '#cc2200',
  hubOpacity:       0.9,
  hubPulseR:        10,
  hubPulseOpacity:  0.4,
  hubPulseDuration: 1.6,
  hubPulseEase:     'sine.inOut',

  hoverDuration:    0.18,
  hoverNodeDelta:   3,
  hoverGlowOpacity: 0.6,
  hoverDotR:        5,

  entranceRingScale:      0.05,
  entranceRingDuration:   0.55,
  entranceRingEase:       'power2.out',
  entranceRingDelay:      0.05,
  entranceStrandOpacity:  0.95,
  entranceStrandDuration: 0.4,
  entranceStrandStagger:  0.04,
  entranceStrandDelay:    0.1,
  entranceNodeScale:      0.4,
  entranceNodeDuration:   0.45,
  entranceNodeStagger:    0.07,
  entranceNodeEase:       'back.out(1.8)',
  entranceNodeDelay:      0.2,

  zoomScale:          5,
  zoomInDuration:     0.5,
  zoomInEase:         'power2.in',
  zoomFadeDuration:   0.15,
  zoomFadeInDuration: 0.3,
  zoomFadeInEase:     'power2.out',

  backOutScale:    0.7,
  backOutDuration: 0.3,
  backOutEase:     'power2.in',
  backInScale:     1.15,
  backInDuration:  0.4,
  backInEase:      'power2.out',

  confirmOutScale:    0.1,
  confirmOutDuration: 0.5,
  confirmOutEase:     'power3.in',
  confirmInScale:     2,
  confirmInDuration:  0.6,
  confirmInEase:      'power2.out',

  crumbOutScale:    0.8,
  crumbOutDuration: 0.25,
  crumbOutEase:     'power2.in',
  crumbInScale:     1.1,
  crumbInDuration:  0.35,
  crumbInEase:      'power2.out',

  pulseMaxR:     40,
  pulseDuration: 0.45,
  pulseEase:     'power2.out',

  resizeDebounceMs: 150,
};

// ── Reduced motion ─────────────────────────────────────────────────────────────
// Honour the OS "reduce motion" setting by collapsing every GSAP duration/delay
// to ~0. A live listener rebuilds the current level so it toggles both ways
// without a full page reload (durations are restored from a baseline snapshot).
const _cfgDefaults = { ...CFG };
const _reducedMotionMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
let _reducedMotion = _reducedMotionMQ.matches;
function _applyReducedMotion() {
  Object.assign(CFG, _cfgDefaults); // restore baseline first so we can toggle off
  if (!_reducedMotion) return;
  Object.keys(CFG).forEach(k => { if (k.toLowerCase().includes('duration')) CFG[k] = 0.001; });
  CFG.entranceRingDelay = CFG.entranceStrandDelay = CFG.entranceNodeDelay = 0;
  CFG.entranceStrandStagger = CFG.entranceNodeStagger = 0;
}
_applyReducedMotion();
_reducedMotionMQ.addEventListener('change', e => {
  _reducedMotion = e.matches;
  _applyReducedMotion();
  buildWeb(currentLevel);
});

// ── Role gating ────────────────────────────────────────────────────────────────
// Mirrors the backend hierarchy (backend/src/routes/*). Every node is always
// drawn; one the user's role cannot use is dimmed and explains itself when
// clicked. This is display only: the backend independently enforces every action.
const ROLE_HIERARCHY = ['viewer', 'community_admin', 'admin', 'owner'];
const ROLE_LABEL = { viewer: 'viewer', community_admin: 'moderator', admin: 'admin', owner: 'owner' };
let _userRole = 'viewer'; // set by webInit() from the selected org's membership role
function _roleIndex(role) {
  const i = ROLE_HIERARCHY.indexOf(role ?? 'viewer');
  return i === -1 ? 0 : i;
}
function _hasRole(minRole) {
  return !minRole || _roleIndex(_userRole) >= _roleIndex(minRole);
}
function _lockedMessage(node) {
  return `${node.label} needs the ${ROLE_LABEL[node.minRole]} role or higher. Your role here is ${ROLE_LABEL[_userRole]}.`;
}

// ── Dashboard context ───────────────────────────────────────────────────────────
// dashboard.js owns the data (orgs, machines, the selected machine) and exposes it
// on window.RC_dashboard. Levels are built from it each time they are drawn.
const _dash = () => window.RC_dashboard || null;
const _orgSlug  = () => _dash()?.orgSlug?.() || (typeof Router !== 'undefined' ? Router.parse().orgSlug : null) || 'dashboard';
const _machine  = () => _dash()?.machine?.() || null;
const _machines = () => _dash()?.machines?.() || [];
const _orgs     = () => _dash()?.orgs?.() || [];

// With a single machine most people do not need a list to pick from, so Machines
// opens it directly. Owners always get the list: Add Machine lives there.
const SKIP_MACHINE_LIST_WHEN_SINGLE = true;
function _skipMachineList() {
  return SKIP_MACHINE_LIST_WHEN_SINGLE && _machines().length === 1 && _userRole !== 'owner';
}

function computeDims() {
  const W = svg.clientWidth  || svg.parentElement.clientWidth  || 900;
  const H = svg.clientHeight || svg.parentElement.clientHeight || 680;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  return { cx: W / 2, cy: H / 2, maxRadius: Math.min(W, H) / 2 - CFG.labelPad, vbW: W, vbH: H };
}

// ══════════════════════════════════════════════════════════════════════════════
// LEVEL DEFINITIONS  (design: Ronin_Vault/Projects/Citadel Web Navigation.md)
// Node flags:
//   isBack    — navigates up the navStack
//   isNav     — loads a page; href may contain {org} and {machine}
//   isModal   — opens an inline modal on dashboard.html (modalId required)
//   isAction  — runs a dashboard action (console, firewall, RSM status/restart)
//   isOrg     — switches to the organization with this slug
//   isMachine — selects the machine with this slug and opens its web
//   isLeaf    — pulses and says "coming soon"; no sub-level
//   minRole   — dims the node and explains why when the role is too low
//   resolve   — optional function returning the level id to open instead of node.id
// A level has either fixed `nodes` or a `build()` that makes them from live data.
// spreadAngles() places built nodes evenly with Back on the left.
// ══════════════════════════════════════════════════════════════════════════════
const BACK = (desc) => ({ id: '_back', label: '↩ Back', desc, color: '#886644', isBack: true });

// buildWeb() expects nodes in ascending angle order, Back last at 180°.
function spreadAngles(nodes) {
  const items  = nodes.filter(n => !n.isBack);
  const back   = nodes.find(n => n.isBack);
  const step   = 360 / (items.length + 1);
  const placed = items.map((n, i) => ({ ...n, angle: -180 + step * (i + 1) }));
  if (back) placed.push({ ...back, angle: 180 });
  return placed;
}

const LEVELS = {

  // ── Home ───────────────────────────────────────────────────────────────────
  root: {
    label: 'Home',
    nodes: [
      { id: 'orgs',     label: 'My Orgs',  angle: -90, desc: 'Your organization and the others you belong to', color: '#00e5ff' },
      { id: 'machines', label: 'Machines', angle:  30, desc: 'RSM installs for this organization: console, firewall, system and more', color: '#00e5ff',
        resolve: () => (_skipMachineList() ? (_dash()?.setMachine?.(_machines()[0]), 'machine') : 'machines') },
      { id: 'account',  label: 'Account',  angle: 150, desc: 'Password, two-factor, sessions and profile', color: '#cc8877' },
    ],
  },

  // ── My Orgs ────────────────────────────────────────────────────────────────
  orgs: {
    label: 'My Orgs',
    build: () => spreadAngles([
      { id: '_orgs-current', label: 'Current Org', desc: 'Open your current organization: members, roles and invitations', color: '#00e5ff', isNav: true, href: '/{org}/orgs' },
      { id: 'change-org',    label: 'Change Org',  desc: 'Switch to another organization you belong to', color: '#00e5ff' },
      BACK('Return to main web'),
    ]),
  },

  'change-org': {
    label: 'Change Org',
    build: () => {
      const current = _orgSlug();
      const nodes = _orgs().map(o => ({
        id:    '_org-' + o.slug,
        label: o.name,
        desc:  o.slug === current ? `Current organization (you are ${ROLE_LABEL[o.role] || o.role})` : `Switch to this organization (you are ${ROLE_LABEL[o.role] || o.role})`,
        color: o.slug === current ? '#00cc44' : '#00e5ff',
        isOrg: o.slug,
      }));
      nodes.push(BACK('Return to My Orgs'));
      return spreadAngles(nodes);
    },
  },

  // ── Machines ───────────────────────────────────────────────────────────────
  machines: {
    label: 'Machines',
    build: () => {
      const nodes = _machines().map(m => {
        const online = String(m.status || '').toLowerCase() === 'online';
        return {
          id:        '_mach-' + m.slug,
          label:     m.name,
          desc:      (online ? 'Online' : 'Offline') + (m.description ? ' · ' + m.description : ''),
          color:     online ? '#00cc44' : '#cc3300',
          isMachine: m.slug,
        };
      });
      nodes.push({ id: '_mach-add', label: 'Add Machine', desc: 'Register a new RSM installation with this organization', color: '#44aa55', isAction: true, apiAction: 'add-machine', minRole: 'owner' });
      nodes.push(BACK('Return to main web'));
      return spreadAngles(nodes);
    },
  },

  // ── One machine ────────────────────────────────────────────────────────────
  machine: {
    label: () => _machine()?.name || 'Machine',
    build: () => spreadAngles([
      { id: '_m-setup',   label: 'Setup',        desc: 'Agent tokens, the sign-in default and deleting this machine', color: '#00e5ff', isAction: true, apiAction: 'tokens', minRole: 'owner' },
      { id: '_m-console', label: 'Console',      desc: 'Live console output from this machine', color: '#00e5ff', isAction: true, apiAction: 'srv-console', minRole: 'admin' },
      { id: '_m-firewall',label: 'Firewall',     desc: 'Rules and ports on this machine', color: '#00e5ff', isAction: true, apiAction: 'fw-view', minRole: 'admin' },
      { id: '_m-servers', label: 'Game Servers', desc: 'The game servers on this machine: start, stop, restart and commands', color: '#00e5ff', isAction: true, apiAction: 'servers', minRole: 'community_admin' },
      { id: '_m-storage', label: 'Storage',      desc: 'Coming soon: disk usage and file tools', color: '#888888', isLeaf: true, minRole: 'community_admin' },
      { id: 'system',     label: 'System',       desc: 'RSM status and control', color: '#00e5ff', minRole: 'community_admin' },
      { id: '_m-forge',   label: 'Forge',        desc: 'Coming soon: install and update game servers', color: '#888888', isLeaf: true, minRole: 'admin' },
      BACK('Go back'),
    ]),
  },

  system: {
    label: 'System',
    build: () => spreadAngles([
      { id: '_rsm-status',  label: 'RSM Status',  desc: 'Version, platform and servers online', color: '#00e5ff', isAction: true, apiAction: 'rsm-status',  minRole: 'community_admin' },
      { id: '_rsm-restart', label: 'RSM Restart', desc: 'Restart the RSM process on this machine', color: '#cc8800', isAction: true, apiAction: 'rsm-restart', action: 'Restart Ronin Server Manager?', minRole: 'admin' },
      BACK('Go back to this machine'),
    ]),
  },

  // ── Account ────────────────────────────────────────────────────────────────
  account: {
    label: 'Account',
    build: () => spreadAngles([
      { id: '_acct-pass',     label: 'Change Password',      desc: 'Change your account password', color: '#00e5ff', isModal: true, modalId: 'changePasswordModal' },
      { id: '_acct-image',    label: 'Update Profile Image', desc: 'Coming soon: add a profile picture (initials stay the default)', color: '#888888', isLeaf: true },
      { id: '_acct-2fa',      label: 'Update 2FA',           desc: 'Add, change or remove two-factor authentication', color: '#00e5ff', isNav: true, href: '/{org}/settings#twofa' },
      { id: '_acct-info',     label: 'Update Info',          desc: 'Open your full profile page', color: '#00e5ff', isNav: true, href: '/{org}/settings' },
      { id: '_acct-sessions', label: 'Active Sessions',      desc: 'See where you are signed in and sign devices out', color: '#00e5ff', isNav: true, href: '/{org}/settings#sessions' },
      BACK('Return to main web'),
    ]),
  },
};

function getLevel(id) {
  const level = LEVELS[id];
  if (!level) return null;
  return { label: levelLabel(id), nodes: level.build ? level.build() : level.nodes };
}

function levelLabel(id) {
  const level = LEVELS[id];
  if (!level) return id;
  return typeof level.label === 'function' ? level.label() : level.label;
}

function _resolveHref(href) {
  const machine = _machine();
  return href
    .replace('{org}', encodeURIComponent(_orgSlug()))
    .replace('{machine}', encodeURIComponent(machine ? machine.slug : ''));
}

// ── URL ↔ level mapping ───────────────────────────────────────────────────────
//   /{org}                          Home
//   /{org}/my-orgs[/change]         My Orgs, Change Org
//   /{org}/machines                 machine list
//   /{org}/machines/{mach}[/system] one machine (and its System level)
//   /{org}/account                  Account
// The agent connects to /{org}/machines/{mach} over WSS; a plain GET there is this page.
function _segmentsFor(level) {
  const slug = _machine()?.slug;
  switch (level) {
    case 'orgs':       return ['my-orgs'];
    case 'change-org': return ['my-orgs', 'change'];
    case 'machines':   return ['machines'];
    case 'machine':    return slug ? ['machines', slug] : ['machines'];
    case 'system':     return slug ? ['machines', slug, 'system'] : ['machines'];
    case 'account':    return ['account'];
    default:           return [];
  }
}

function urlForLevel(orgSlug, level) {
  return '/' + [orgSlug, ..._segmentsFor(level)].join('/');
}

function _pushUrl() {
  if (typeof Router !== 'undefined') Router.push(urlForLevel(_orgSlug(), currentLevel));
}

// Reads the address bar. Selecting a machine from the URL is a side effect, so the
// machine-scoped levels know which machine they belong to.
function stateFromUrl() {
  const [section, second, third] = window.location.pathname.split('/').filter(Boolean).slice(1);

  if (section === 'my-orgs') {
    return second === 'change'
      ? { navStack: ['root', 'orgs'], currentLevel: 'change-org' }
      : { navStack: ['root'],         currentLevel: 'orgs' };
  }
  if (section === 'account') return { navStack: ['root'], currentLevel: 'account' };

  if (section === 'machines') {
    const direct = _skipMachineList();
    const wanted = second
      ? _machines().find(m => m.slug === second)
      : (direct ? _machines()[0] : null);
    if (!wanted) return { navStack: ['root'], currentLevel: 'machines' };

    _dash()?.setMachine?.(wanted);
    const base = direct ? ['root'] : ['root', 'machines'];
    if (second && third === 'system') return { navStack: [...base, 'machine'], currentLevel: 'system' };
    return { navStack: base, currentLevel: 'machine' };
  }

  return { navStack: [], currentLevel: 'root' };
}

// ── State ────────────────────────────────────────────────────────────────────
const svg          = document.getElementById('webSvg');
const webContainer = document.getElementById('webContainer');
const breadcrumb   = document.getElementById('breadcrumb');
const tooltip      = document.getElementById('nodeTooltip');
const tooltipTitle = document.getElementById('tooltipTitle');
const tooltipDesc  = document.getElementById('tooltipDesc');
const actionPanel  = document.getElementById('actionPanel');
const actionTitle  = document.getElementById('actionTitle');
const actionDesc   = document.getElementById('actionDesc');
const actionConfirm = document.getElementById('actionConfirm');
const actionDeny   = document.getElementById('actionDeny');

let navStack     = [];
let currentLevel = 'root';
let centerAnim   = null;

// ── SVG helpers ──────────────────────────────────────────────────────────────
function el(tag, attrs = {}) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

// Every angle the web has a strand at: one per node, plus enough in each gap that
// the web looks the same whether it carries three buttons or eight.
function strandAngles(nodeAngles) {
  return nodeAngles.flatMap((from, i) => {
    let gap = nodeAngles[(i + 1) % nodeAngles.length] - from;
    if (gap <= 0) gap += 360;
    const parts = Math.ceil(gap / CFG.maxStrandGap);
    return Array.from({ length: parts }, (_, k) => from + (gap * k) / parts);
  });
}

// ── Build / render a web level ────────────────────────────────────────────────
function buildWeb(levelId) {
  const level = getLevel(levelId);
  if (!level) return;

  if (centerAnim) { centerAnim.kill(); centerAnim = null; }
  while (svg.firstChild) svg.removeChild(svg.firstChild);

  const { cx, cy, maxRadius } = computeDims();
  const { rings, nodeRingFactor, nodeR } = CFG;

  // ARIA: present the web as a labelled navigation region for assistive tech.
  svg.setAttribute('role', 'navigation');
  svg.setAttribute('aria-label', `${level.label} navigation web`);

  // Every node is drawn. Ones the user's role can't use are dimmed (see `locked`
  // below) and say why when clicked, so nothing is hidden or guessed at.
  const nodes = level.nodes;

  // ── Defs ─────────────────────────────────────────────────────────────────
  const defs     = el('defs');
  const nodeGlow = el('filter', { id: 'ng', x: '-100%', y: '-100%', width: '300%', height: '300%' });
  const ngBlur   = el('feGaussianBlur', { stdDeviation: String(CFG.glowBlur), result: 'blur' });
  const ngMerge  = el('feMerge');
  ngMerge.append(el('feMergeNode', { in: 'blur' }), el('feMergeNode', { in: 'SourceGraphic' }));
  nodeGlow.append(ngBlur, ngMerge);
  defs.appendChild(nodeGlow);
  svg.appendChild(defs);

  // ── Ambient ──────────────────────────────────────────────────────────────
  svg.appendChild(el('circle', {
    cx, cy,
    r: maxRadius * CFG.ambientRadiusFactor,
    fill: 'none',
    stroke: CFG.ambientColor,
    'stroke-width': CFG.ambientWidth,
  }));

  // ── Pre-compute angles ───────────────────────────────────────────────────
  const mainAngles = nodes.map(n => n.angle);
  const allAngles  = strandAngles(mainAngles);

  // ── Radial strands ───────────────────────────────────────────────────────
  mainAngles.forEach(angle => {
    const rad = angle * Math.PI / 180;
    svg.appendChild(el('line', {
      x1: cx, y1: cy,
      x2: cx + Math.cos(rad) * maxRadius,
      y2: cy + Math.sin(rad) * maxRadius,
      stroke: CFG.strandMainColor,
      'stroke-width': String(CFG.strandMainWidth),
      opacity: String(CFG.strandMainOpacity),
    }));
  });

  const secStartR = (CFG.strandSecStartRing / rings) * maxRadius;
  allAngles.forEach(angle => {
    if (mainAngles.includes(angle)) return;
    const rad = angle * Math.PI / 180;
    svg.appendChild(el('line', {
      x1: cx + Math.cos(rad) * secStartR,
      y1: cy + Math.sin(rad) * secStartR,
      x2: cx + Math.cos(rad) * maxRadius,
      y2: cy + Math.sin(rad) * maxRadius,
      stroke: CFG.strandSecColor,
      'stroke-width': String(CFG.strandSecWidth),
      opacity: String(CFG.strandSecOpacity),
    }));
  });

  // ── Concentric rings ─────────────────────────────────────────────────────
  for (let r = 1; r <= rings; r++) {
    const jitter  = CFG.ringJitter[r] ?? 1;
    const radius  = (r / rings) * maxRadius * jitter;
    const isOuter = r === rings;
    const stroke  = isOuter ? CFG.ringColorOuter : CFG.ringColorInner;
    const sw      = isOuter ? CFG.ringWidthOuter  : CFG.ringWidthInner;
    const opacity = (CFG.ringOpacityBase + (r / rings) * CFG.ringOpacityRange).toFixed(2);

    for (let i = 0; i < allAngles.length; i++) {
      const a1  = allAngles[i] * Math.PI / 180;
      const a2  = allAngles[(i + 1) % allAngles.length] * Math.PI / 180;
      const x1  = cx + Math.cos(a1) * radius;
      const y1  = cy + Math.sin(a1) * radius;
      const x2  = cx + Math.cos(a2) * radius;
      const y2  = cy + Math.sin(a2) * radius;
      // Midpoint along the SHORT arc. A plain average puts the control point on the
      // opposite side of the web for the segment that wraps past ±180°.
      const aMid = a1 + Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1)) / 2;
      const cxP  = cx + Math.cos(aMid) * radius * CFG.sagFactor;
      const cyP  = cy + Math.sin(aMid) * radius * CFG.sagFactor;

      const isMainSeg  = mainAngles.includes(allAngles[i]) && mainAngles.includes(allAngles[(i + 1) % allAngles.length]);
      const segOpacity = isMainSeg ? opacity : (parseFloat(opacity) * CFG.secSegOpacityFactor).toFixed(2);
      const segSW      = isMainSeg ? String(sw) : String(CFG.secSegWidth);

      svg.appendChild(el('path', {
        d: `M ${x1} ${y1} Q ${cxP} ${cyP} ${x2} ${y2}`,
        fill: 'none',
        stroke,
        'stroke-width': segSW,
        opacity: segOpacity,
      }));
    }
  }

  // ── Nodes ────────────────────────────────────────────────────────────────
  const nodeRadius = maxRadius * nodeRingFactor;

  nodes.forEach(node => {
    const rad   = node.angle * Math.PI / 180;
    const nx    = cx + Math.cos(rad) * nodeRadius;
    const ny    = cy + Math.sin(rad) * nodeRadius;
    const locked = !_hasRole(node.minRole);
    const color  = locked ? CFG.nodeLockedColor : (node.color || CFG.nodeDefaultColor);
    const tipDesc = locked
      ? `${node.desc ? node.desc.replace(/\.?$/, '. ') : ''}Needs the ${ROLE_LABEL[node.minRole]} role or higher.`
      : (node.desc || '');

    const g = el('g', { class: locked ? 'wnode locked' : 'wnode', 'data-id': node.id });
    g.style.cursor = locked ? 'not-allowed' : 'pointer';
    g.setAttribute('role', 'button');
    g.setAttribute('tabindex', '0');
    if (locked) g.setAttribute('aria-disabled', 'true');
    g.setAttribute('aria-label', node.label + (tipDesc ? ': ' + tipDesc : ''));

    const glowRing = el('circle', {
      cx: nx, cy: ny,
      r: CFG.glowRingR,
      fill: 'none',
      stroke: color,
      'stroke-width': String(CFG.glowRingWidth),
      opacity: '0',
    });
    glowRing.style.filter = `blur(${CFG.glowRingBlur}px)`;
    g.appendChild(glowRing);

    const circle = el('circle', {
      cx: nx, cy: ny,
      r: nodeR,
      fill: CFG.nodeFill,
      stroke: color,
      'stroke-width': String(CFG.nodeStrokeWidth),
      filter: 'url(#ng)',
    });
    g.appendChild(circle);

    const dot = el('circle', {
      cx: nx, cy: ny,
      r: CFG.innerDotR,
      fill: color,
      opacity: String(CFG.innerDotOpacity),
    });
    g.appendChild(dot);

    // Label positioning
    const sinA = Math.sin(rad);
    const cosA = Math.cos(rad);
    let lx = nx, ly = ny, anchor = 'middle';

    if (Math.abs(sinA) >= Math.abs(cosA)) {
      ly = ny + (sinA > 0 ? CFG.labelOffsetBelow : -CFG.labelOffsetAbove);
    } else {
      const pad = nodeR + CFG.labelSidePad;
      lx = nx + (cosA > 0 ? pad : -pad);
      ly = ny + CFG.labelSideVertOffset;
      anchor = cosA > 0 ? 'start' : 'end';
    }

    const label = el('text', {
      x: lx, y: ly,
      'text-anchor': anchor,
      fill: locked ? CFG.nodeLockedColor : CFG.labelColor,
      'font-size': CFG.labelFontSize,
      'font-family': CFG.labelFont,
      'font-weight': CFG.labelFontWeight,
      'pointer-events': 'none',
    });
    label.textContent = node.label;
    g.appendChild(label);

    // Hover
    g.addEventListener('mouseenter', () => {
      gsap.to(circle,   { attr: { r: nodeR + CFG.hoverNodeDelta }, duration: CFG.hoverDuration });
      gsap.to(glowRing, { opacity: CFG.hoverGlowOpacity,          duration: CFG.hoverDuration });
      gsap.to(dot,      { attr: { r: CFG.hoverDotR }, opacity: 1, duration: CFG.hoverDuration });
      tooltipTitle.textContent = node.label;
      tooltipDesc.textContent  = tipDesc;
      tooltip.classList.add('visible');
    });

    g.addEventListener('mouseleave', () => {
      gsap.to(circle,   { attr: { r: nodeR },                                     duration: CFG.hoverDuration });
      gsap.to(glowRing, { opacity: 0,                                             duration: CFG.hoverDuration });
      gsap.to(dot,      { attr: { r: CFG.innerDotR }, opacity: CFG.innerDotOpacity, duration: CFG.hoverDuration });
      tooltip.classList.remove('visible');
    });

    g.addEventListener('click', () => handleClick(node, nx, ny));
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleClick(node, nx, ny); }
    });
    // Keyboard focus should surface the same tooltip as hover.
    g.addEventListener('focus', () => {
      tooltipTitle.textContent = node.label;
      tooltipDesc.textContent  = tipDesc;
      tooltip.classList.add('visible');
    });
    g.addEventListener('blur', () => tooltip.classList.remove('visible'));
    svg.appendChild(g);
  });

  // ── Centre hub ───────────────────────────────────────────────────────────
  const hub = el('circle', {
    cx, cy,
    r: CFG.hubR,
    fill: CFG.hubColor,
    opacity: String(CFG.hubOpacity),
    id: 'hub',
  });
  svg.appendChild(hub);

  centerAnim = gsap.to(hub, {
    attr: { r: CFG.hubPulseR },
    opacity: CFG.hubPulseOpacity,
    duration: CFG.hubPulseDuration,
    repeat: -1,
    yoyo: true,
    ease: CFG.hubPulseEase,
  });

  // ── Entrance animation ───────────────────────────────────────────────────
  const wnodes  = svg.querySelectorAll('.wnode');
  const ringEls = svg.querySelectorAll('circle:not(.wnode circle)');

  gsap.set(wnodes,  { opacity: 0, scale: CFG.entranceNodeScale, transformOrigin: `${cx}px ${cy}px` });
  gsap.set(ringEls, { opacity: 0, scale: CFG.entranceRingScale, transformOrigin: `${cx}px ${cy}px` });
  gsap.set(svg.querySelectorAll('line'), { opacity: 0 });

  gsap.to(ringEls, { opacity: 1, scale: 1, duration: CFG.entranceRingDuration, ease: CFG.entranceRingEase, delay: CFG.entranceRingDelay });
  gsap.to(svg.querySelectorAll('line'), { opacity: CFG.entranceStrandOpacity, duration: CFG.entranceStrandDuration, stagger: CFG.entranceStrandStagger, delay: CFG.entranceStrandDelay });
  gsap.to(wnodes,  { opacity: 1, scale: 1, duration: CFG.entranceNodeDuration, stagger: CFG.entranceNodeStagger, ease: CFG.entranceNodeEase, delay: CFG.entranceNodeDelay });

  updateBreadcrumb();
}

// ── Click handler ─────────────────────────────────────────────────────────────
function handleClick(node, nx, ny) {
  tooltip.classList.remove('visible');

  if (node.isBack) { navigateBack(); return; }

  // A node the role can't use still reacts, and says why.
  if (!_hasRole(node.minRole)) {
    pulseNode(nx, ny, CFG.nodeLockedColor);
    _toast(_lockedMessage(node), 'error');
    return;
  }

  if (node.isNav)     { window.location.href = _resolveHref(node.href); return; }
  if (node.isModal)   { openNodeModal(node.modalId);                    return; }
  if (node.isAction)  { _dispatchAction(node);                          return; }
  if (node.isOrg)     { _switchOrg(node.isOrg);                         return; }
  if (node.isMachine) { _enterMachine(node.isMachine, node, nx, ny);    return; }
  if (node.isLeaf || !LEVELS[node.id]) {
    pulseNode(nx, ny, node.color || CFG.nodeDefaultColor);
    _toast(`${node.label} is coming soon.`, 'info');
    return;
  }

  navigateTo(node, nx, ny, node.resolve ? node.resolve() : node.id);
}

// The machine list is loaded once at boot, so status dots and new machines can be
// stale. Entering the Machines level refetches it (one request) and redraws only if
// something changed.
function _refreshMachines() {
  const signature = () => JSON.stringify(_machines().map(m => [m.id, m.status]));
  const before = signature();
  Promise.resolve(_dash()?.reloadMachines?.()).then(() => {
    if (currentLevel === 'machines' && signature() !== before) buildWeb('machines');
  });
}

function _enterMachine(slug, node, nx, ny) {
  const machine = _machines().find(m => m.slug === slug);
  if (!machine) { _toast('That machine is no longer available.', 'error'); return; }
  _dash()?.setMachine?.(machine);
  navigateTo(node, nx, ny, 'machine');
}

// Picks another organization: the dashboard reloads its role and machines, then the
// web starts again from Home with that organization loaded.
async function _switchOrg(slug) {
  const dash = _dash();
  if (!dash?.switchOrg) { _toast('Dashboard controller not ready.', 'error'); return; }
  try {
    await dash.switchOrg(slug);
  } catch (err) {
    _toast(err.message || 'Could not switch organization.', 'error');
    return;
  }
  navStack = [];
  currentLevel = 'root';
  _pushUrl();
  _returnHome();
}

function openNodeModal(modalId) {
  const m = document.getElementById(modalId);
  if (m) m.classList.add('open');
}

// ── Forward navigation ────────────────────────────────────────────────────────
function navigateTo(node, nx, ny, targetId = node.id) {
  navStack.push(currentLevel);
  currentLevel = targetId;
  _pushUrl();
  if (targetId === 'machines') _refreshMachines();

  const svgRect  = svg.getBoundingClientRect();
  const cRect    = webContainer.getBoundingClientRect();
  const vbParts  = svg.getAttribute('viewBox').split(' ');
  const vbW      = parseFloat(vbParts[2]) || svgRect.width;
  const vbH      = parseFloat(vbParts[3]) || svgRect.height;
  const scaleX   = svgRect.width  / vbW;
  const scaleY   = svgRect.height / vbH;
  const screenNx = svgRect.left + nx * scaleX;
  const screenNy = svgRect.top  + ny * scaleY;
  const originX  = ((screenNx - cRect.left) / cRect.width  * 100).toFixed(1) + '%';
  const originY  = ((screenNy - cRect.top)  / cRect.height * 100).toFixed(1) + '%';

  gsap.set(webContainer, { transformOrigin: `${originX} ${originY}` });
  const tl = gsap.timeline();
  tl.to(webContainer, {
    scale: CFG.zoomScale,
    duration: CFG.zoomInDuration,
    ease: CFG.zoomInEase,
  })
  .to(webContainer, { opacity: 0, duration: CFG.zoomFadeDuration })
  .call(() => {
    buildWeb(currentLevel);
    gsap.set(webContainer, { scale: 1, opacity: 0, transformOrigin: '50% 50%' });
  })
  .to(webContainer, { opacity: 1, duration: CFG.zoomFadeInDuration, ease: CFG.zoomFadeInEase });
}

// ── Back navigation ───────────────────────────────────────────────────────────
function navigateBack() {
  if (navStack.length === 0) return;
  currentLevel = navStack.pop();
  _pushUrl();

  const tl = gsap.timeline();
  tl.to(webContainer, { opacity: 0, scale: CFG.backOutScale, duration: CFG.backOutDuration, ease: CFG.backOutEase })
  .call(() => {
    buildWeb(currentLevel);
    gsap.set(webContainer, { opacity: 0, scale: CFG.backInScale, transformOrigin: '50% 50%' });
  })
  .to(webContainer, { opacity: 1, scale: 1, duration: CFG.backInDuration, ease: CFG.backInEase });
}

// ── Action dispatch ─────────────────────────────────────────────────────────────
// Each isAction node carries an `apiAction`. Read-only / input-gathering actions
// (firewall view/add/remove, status, live console) open the dashboard's panels;
// the only destructive one-shot (RSM restart) routes through the confirm/deny
// panel. Machine-level work flows through the portal relay
// (POST /api/agent/:id/command); the console instead opens an SSE stream
// (GET /api/agent/:id/stream) via console.js.
function _dispatchAction(node) {
  const dash = window.RC_dashboard;
  if (!dash) { _toast('Dashboard controller not ready.', 'error'); return; }

  switch (node.apiAction) {
    case 'fw-view':     dash.openFirewall('list');          break;
    case 'rsm-status':  dash.rsmStatus();                   break;
    case 'rsm-restart': _confirmAction(node, () => dash.rsmRestart()); break;
    case 'srv-console': dash.openConsole();                 break;
    case 'servers':     dash.openServers();                 break;
    case 'add-machine': window.RC_machineModals?.openAddMachine(); break;
    case 'tokens':      window.RC_machineModals?.openTokens(dash.machine()); break;
    default:            _toast(`Unknown action: ${node.apiAction}`, 'error');
  }
}

function _toast(msg, type) {
  if (typeof window.RC_showToast === 'function') window.RC_showToast(msg, type);
  else console[type === 'error' ? 'error' : 'log']('[RC]', msg);
}

// Confirm/deny panel for destructive one-shot actions. Runs `onConfirm` then
// returns the web to root with the existing zoom animation.
function _confirmAction(node, onConfirm) {
  actionTitle.textContent = node.action || node.label;
  actionDesc.textContent  = node.desc   || '';
  actionPanel.classList.add('visible');

  actionConfirm.onclick = async () => {
    actionPanel.classList.remove('visible');
    actionConfirm.disabled = true;
    try {
      await onConfirm();
    } catch (err) {
      _toast(err.message || 'Action failed.', 'error');
    } finally {
      actionConfirm.disabled = false;
    }

    currentLevel = 'root';
    navStack = [];
    _pushUrl();
    _returnHome();
  };

  actionDeny.onclick = () => {
    actionPanel.classList.remove('visible');
  };
}

// Zoom-out back to Home, shared by confirmed actions and organization switches.
function _returnHome() {
  const tl = gsap.timeline();
  tl.to(webContainer, { scale: CFG.confirmOutScale, opacity: 0, duration: CFG.confirmOutDuration, ease: CFG.confirmOutEase })
  .call(() => {
    buildWeb('root');
    gsap.set(webContainer, { scale: CFG.confirmInScale, opacity: 0 });
  })
  .to(webContainer, { scale: 1, opacity: 1, duration: CFG.confirmInDuration, ease: CFG.confirmInEase });
}

// ── Node pulse (leaf / unimplemented) ────────────────────────────────────────
function pulseNode(nx, ny, color) {
  const ripple = el('circle', { cx: nx, cy: ny, r: CFG.nodeR, fill: color, 'pointer-events': 'none' });
  svg.appendChild(ripple);
  gsap.to(ripple, {
    attr: { r: CFG.pulseMaxR },
    opacity: 0,
    duration: CFG.pulseDuration,
    ease: CFG.pulseEase,
    onComplete: () => svg.removeChild(ripple),
  });
}

// ── Breadcrumb ────────────────────────────────────────────────────────────────
function _escHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function updateBreadcrumb() {
  const stack = ['root', ...navStack.filter(l => l !== 'root')];
  if (currentLevel !== 'root') stack.push(currentLevel);

  breadcrumb.innerHTML = stack.map((lid, i) => {
    const isLast = i === stack.length - 1;
    // Machine names come from the database, so they are escaped before innerHTML.
    const lbl    = _escHtml(levelLabel(lid));
    let html = `<span class="crumb ${isLast ? 'active' : ''}" data-lid="${_escHtml(lid)}">${lbl}</span>`;
    if (!isLast) html += `<span class="crumb-sep">›</span>`;
    return html;
  }).join('');

  breadcrumb.querySelectorAll('.crumb:not(.active)').forEach(crumb => {
    crumb.addEventListener('click', () => {
      const targetId = crumb.dataset.lid;
      if (targetId === 'root') {
        navStack     = [];
        currentLevel = 'root';
      } else {
        const idx = navStack.indexOf(targetId);
        if (idx >= 0) {
          navStack     = navStack.slice(0, idx);
          currentLevel = targetId;
        }
      }
      _pushUrl();
      const tl = gsap.timeline();
      tl.to(webContainer, { opacity: 0, scale: CFG.crumbOutScale, duration: CFG.crumbOutDuration, ease: CFG.crumbOutEase })
      .call(() => {
        buildWeb(currentLevel);
        gsap.set(webContainer, { opacity: 0, scale: CFG.crumbInScale });
      })
      .to(webContainer, { opacity: 1, scale: 1, duration: CFG.crumbInDuration, ease: CFG.crumbInEase });
    });
  });
}

// ── Init ──────────────────────────────────────────────────────────────────────
let resizeTimer;
let _webInitDone = false;

// The address may belong to another organization (Back after Change Org), so that
// is loaded first: the screen must never show one org under another's address.
async function _restoreFromUrl() {
  const path = window.location.pathname;
  const slug = path.split('/')[1];
  if (slug !== _orgSlug() && _orgs().some(o => o.slug === slug)) {
    try {
      await _dash().switchOrg(slug);
    } catch (err) {
      _toast(err.message || 'Could not switch organization.', 'error');
    }
    if (window.location.pathname !== path) return; // moved again meanwhile
  }
  const state = stateFromUrl();
  navStack     = state.navStack;
  currentLevel = state.currentLevel;
  if (typeof Router !== 'undefined') Router.replace(urlForLevel(_orgSlug(), currentLevel));
  buildWeb(currentLevel);
}

// Entry point — call from dashboard.js after initShell() resolves, passing the
// user's role for the selected org. Restores URL state, renders, and wires
// popstate + a ResizeObserver. Idempotent: a second call only updates the role.
function webInit(userRole) {
  _userRole = userRole || 'viewer';

  if (_webInitDone) { buildWeb(currentLevel); return; }
  _webInitDone = true;

  const restored = stateFromUrl();
  navStack     = restored.navStack;
  currentLevel = restored.currentLevel;
  // Settle on the canonical address (for example /dashboard becomes /{org}).
  if (typeof Router !== 'undefined') Router.replace(urlForLevel(_orgSlug(), currentLevel));
  buildWeb(currentLevel);

  // Browser back/forward: re-derive state from the new URL.
  window.addEventListener('popstate', _restoreFromUrl);

  // ResizeObserver is more accurate than window.resize and avoids firing on
  // unrelated viewport chrome changes (scrollbars, DevTools docking).
  const ro = new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => buildWeb(currentLevel), CFG.resizeDebounceMs);
  });
  ro.observe(webContainer);
}

// Expose for the dashboard controller. webSetRole() is used when the organization
// changes: the role is per organization, and the caller redraws afterwards.
window.webInit = webInit;
window.webSetRole = (role) => { _userRole = role || 'viewer'; };
// Redraws the current level after data changed under it (a machine was added).
window.webRefresh = () => buildWeb(currentLevel);
// Back to Home, for when the level on screen no longer exists (its machine was deleted).
window.webGoHome = () => { navStack = []; currentLevel = 'root'; _pushUrl(); buildWeb('root'); };
