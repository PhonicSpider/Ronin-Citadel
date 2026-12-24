/* landing-config.js — Ronin Citadel landing page content configuration
   Edit this file to update any text, links, icons, or card data.
   Layout/dimension vars live in css/landing.css
   Rendering logic lives in js/landing.js                                     */

// ════════════════════════════════════════════════════════════════════════════
// PAGE CONFIGURATION — all changeable content in one place.
// ════════════════════════════════════════════════════════════════════════════
const PAGE_CONFIG = {

  // ── Site identity ──────────────────────────────────────────────────────
  logoIcon: '/images/screenshots/rclogo.webp',
  logoText: 'Ronin Citadel',
  navTitle: 'Ronin Empire',

  // ── Navbar links ───────────────────────────────────────────────────────
  navLinks: [
    { label: 'Sign Up',     href: '/register', style: 'ghost'   },
    { label: 'Open Portal', href: '/login',    style: 'primary' },
  ],

  // ── Hero ───────────────────────────────────────────────────────────────
  hero: {
    eyebrow:        'Ronin Empire · Game Server Portal',
    titleLine1:     'One dashboard.',
    titleHighlight: 'Every tool you need.',
    subtitle:       'Watch live console output and manage firewall rules on your game server machines from one secure web interface, without opening a remote desktop session.',
    subtitleHighlight: 'Don\'t have a game server? No worries, take care of your personal system with the separate apps that RSM is built on, such as Ronin Vitals for system health, Portier for port management, and Disk for storage analysis.',
    cta: [
      { label: 'Open Portal',   href: '/login',    style: 'primary' },
      { label: 'View Features', href: '#features',    style: 'ghost'   },
    ],
  },

  // ── Setup guide banner ─────────────────────────────────────────────────
  guide: {
    eyebrow: 'Getting Started',
    title:   'Connect RSM to Citadel',
    icon:    '🔗',
    desc:    'New to Ronin? Follow the step-by-step guide to install Ronin Server Manager on your dedicated machine and link it to the portal. It takes about 10 minutes.',
    steps:   ['Download &amp; install RSM', 'Create account &amp; org', 'Add a machine', 'Generate agent token', 'Connect &amp; go live'],
    tags:    ['Step-by-Step', '~10 Minutes', 'No Config Files', 'Any Browser'],
    href:    '/get-started',
  },

  // ── Feature sidebar list ────────────────────────────────────────────────
  featureList: [
    { label: 'Setup Guide',         card: 'setup'   },
    { label: 'Server Management',   card: 'rsm'     },
    { label: 'System Health',       card: 'private' },
    { label: 'Firewall Control',    card: 'portier' },
    { label: 'Disk Analysis',       card: 'disk'    },
    { label: 'Server Provisioning', card: 'forge'   },
    { label: 'Live Console',        card: 'console' },
    { label: 'CPU & RAM Monitor',   card: 'monitor' },
    { label: 'Role-Based Access',   card: 'roles'   },
    { label: 'Two-Factor Auth',     card: '2fa'     },
    { label: 'Team Management',     card: 'team'    },
    { label: 'Remote Access',       card: 'remote'  },
  ],

  // ── Feature cards ───────────────────────────────────────────────────────
  // href:  where the card navigates on click - omit to make card non-clickable
  // badge: shown above the title instead of eyebrow (e.g. "Coming Soon")
  // img:   path to a background photo relative to index.html, e.g.
  //        'images/cards/rsm.jpg'
  //        Drop photos in: Ronin_Citadel/images/cards/
  //        When img is set it replaces the atmospheric gradient. Remove the
  //        comment (//) from the img line for each card once the file exists.
  cards: [
    {
      id:      'rsm',
      eyebrow: 'Server Management',
      title:   'Ronin Server Manager',
      icon:    '⚡',
      // img:  'images/cards/rsm.jpg',
      desc:    'A desktop app to start, stop and restart game server processes, with CPU and RAM monitoring, live console output and command input. Connect it to Citadel to check on your machine from a browser.',
      tags:    ['Process Control', 'Live Console', 'CPU / RAM', 'Multi-Server'],
      href:    '/server-manager',
    },
    {
      id:      'private',
      eyebrow: 'System Health',
      title:   'Ronin Vitals',
      icon:    '🩺',
      // img:  'images/cards/self-diagnosing.jpg',
      desc:    'Take care of your personal system with Ronin Vitals. Scan, monitor, secure, and optimize your system\'s health and performance effortlessly.',
      tags:    ['Health Checks', 'Performance Monitoring', 'Automated Insights', 'System Checks', 'System Security', 'Debloating'],
      href:    '/system-health',
    },
    {
      id:      'portier',
      eyebrow: 'Firewall Control',
      title:   'Ronin Portier',
      icon:    '🛡',
      // img:  'images/cards/portier.jpg',
      desc:    'Manage Windows Firewall rules for your game servers, with saved port profiles and live process lookup. A connected machine\'s rules can also be managed from the portal.',
      tags:    ['Firewall Rules', 'Port Profiles', 'Conflict Detection'],
      href:    '/firewall',
    },
    {
      id:      'disk',
      eyebrow: 'Storage Analysis',
      title:   'Ronin Disk Manager',
      icon:    '💾',
      // img set in css/landing.css (#card-disk .card-img) like the other cards
      desc:    'NTFS-native disk analysis using MFT scanning for near-instant results. Tree and treemap views, duplicate and largest-file finders, and safe file operations that default to the Recycle Bin.',
      tags:    ['MFT Scanning', 'Duplicate Finder', 'Safe Cleanup'],
      href:    '/disk-manager',
    },
    {
      id:    'forge',
      title: 'Ronin Forge',
      icon:  '⚙',
      badge: 'Coming Soon',
      // img: 'images/cards/forge.jpg',
      desc:  'Download and install game server files by game type. Supports Minecraft, Space Engineers, Ark, and more. Built-in config editor. Run standalone or import directly into RSM.',
      tags:  ['Auto-Download', 'Config Editor', 'RSM Integration'],
      href:  '/forge',
    },
    {
      id:      'console',
      eyebrow: 'Real-Time Output',
      title:   'Live Console',
      icon:    '⌨',
      // img:  'images/cards/console.jpg',
      desc:    'Watch live and recent console output from your game servers in your browser.',
      tags:    ['Live Output', 'Recent History', 'Level Filter', 'No RDP Needed'],
      href:    '/live-console',
    },
    {
      id:      'monitor',
      eyebrow: 'Resource Monitoring',
      badge:   'Coming Soon',
      title:   'CPU & RAM Monitor',
      icon:    '📊',
      // img:  'images/cards/monitor.jpg',
      desc:    'Planned: CPU and memory usage per server in the portal. Today these gauges are in the Ronin Server Manager desktop app.',
      tags:    ['Planned', 'Per-Server Stats'],
      href:    '/resource-monitor',
    },
    {
      id:      'roles',
      eyebrow: 'Access Control',
      title:   'Role-Based Access',
      icon:    '🔐',
      // img:  'images/cards/roles.jpg',
      desc:    'Four roles decide who can do what: viewer, community admin, admin and owner. The portal checks them on the server for every action.',
      tags:    ['Four Roles', 'Server-Enforced', 'Owner Control'],
      href:    '/role-based-access',
    },
    {
      id:      '2fa',
      eyebrow: 'Security',
      title:   'Two-Factor Authentication',
      icon:    '🔑',
      // img:  'images/cards/2fa.jpg',
      desc:    'Protect your account with TOTP two-factor authentication. Once it is on, signing in also takes a code from your authenticator app.',
      tags:    ['TOTP Standard', 'QR Code Setup', 'Backup Codes', 'Rate Limited Login'],
      href:    '/two-factor-auth',
    },
    {
      id:      'team',
      eyebrow: 'Community Tools',
      title:   'Team Management',
      icon:    '👥',
      // img:  'images/cards/team.jpg',
      desc:    'Invite people by email, choose their role and remove access when you need to, without touching any config files.',
      tags:    ['Email Invites', 'Role Assignment', 'Instant Changes'],
      href:    '/team-management',
    },
    {
      id:      'remote',
      eyebrow: 'Anywhere Access',
      title:   'Remote Access',
      icon:    '🌐',
      // img:  'images/cards/remote.jpg',
      desc:    'Reach the portal from any browser over HTTPS. Ronin Server Manager connects outward, so your machine needs no open inbound ports.',
      tags:    ['HTTPS Encrypted', 'Any Browser', 'No VPN Required', 'Rate Limited Login'],
      href:    '/remote-access',
    },
  ],
};
