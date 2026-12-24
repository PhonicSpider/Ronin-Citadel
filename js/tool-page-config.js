/* tool-page-config.js — Ronin Citadel tool / feature detail page data
   All content for every tool page lives here.
   Rendering logic lives in js/tool-page.js                                   */

// ── Shared site identity (used by the navbar on every tool page) ─────────────
const SITE = {
  logoIcon: '/images/screenshots/rclogo.webp',
  logoText: 'Ronin Citadel',
  navTitle: 'Ronin Empire',
  navLinks: [
    { label: 'Home',         href: '/',       style: 'ghost'   },
    { label: 'Open Portal',  href: '/login',  style: 'primary' },
  ],
};

// ════════════════════════════════════════════════════════════════════════════
// TOOL DEFINITIONS
//
// type: 'app'     — standalone downloadable application
//       'feature' — built into the Ronin Citadel portal, no download
//
// img (hero):   optional background photo for the hero, relative to index.html
//               Falls back to the atmospheric CSS gradient if omitted.
//
// screenshots:  optional array of { src, caption, layout } objects.
//               layout: 'full'  — single image, full container width (default)
//                       'grid'  — pair up adjacent entries side-by-side
//               Drop screenshots in: images/screenshots/
//
// features[].img: optional screenshot shown inside a feature tile.
//                 Drop in:  images/screenshots/
// ════════════════════════════════════════════════════════════════════════════
const TOOLS = {

  // ── Ronin Server Manager ─────────────────────────────────────────────────
  rsm: {
    id:       'rsm',
    name:     'Ronin Server Manager',
    eyebrow:  'Server Management',
    tagline:  'Full control over your game servers, from anywhere.',
    icon:     '⚡',
    type:     'app',
    // img:   'images/cards/rsm.jpg',
    desc:     'Ronin Server Manager is a desktop application for managing game server processes on a Windows dedicated server. Start, stop, and restart servers, stream live console output, and monitor CPU and RAM in real time. It works standalone, and can connect to the Ronin Citadel portal for console viewing and firewall control from a browser.',
    platform: 'Windows 10 / 11',
    requires: 'Nothing extra (installer)',
    version:  '1.10.0',
    size:     '~74 MB',
    download: 'https://github.com/PhonicSpider/Ronin-Server-Manager/releases/latest',
    github:   'https://github.com/PhonicSpider/Ronin-Server-Manager',
    screenshots: [
      { src: 'images/apps/rsm-overview.webp', caption: 'Ronin Server Manager: CPU, RAM and the boot log across all your servers.', layout: 'full' },
      { src: 'images/apps/portal-servers.webp', caption: 'The same servers in the Citadel Portal, from any browser. Sample data.', layout: 'full' },
      // { src: 'images/screenshots/rsm-console.jpg', caption: 'Live console streaming — type a command and see the response in real time.', layout: 'grid' },
      // { src: 'images/screenshots/rsm-stats.jpg',   caption: 'Per-server resource monitor with historical usage graphs.', layout: 'grid' },
    ],
    features: [
      { icon: '▶', title: 'Process Control',  desc: 'Start, stop, and restart game server processes with a single click. No command line required.' },
      { icon: '⌨', title: 'Live Console',     desc: 'Stream real-time console output for any server. Send commands and read responses directly from the UI.' },
      { icon: '📊', title: 'Resource Monitor',desc: 'Live CPU and RAM usage per server, updated in real time so you can catch runaway processes before they impact players.' },
      { icon: '🔌', title: 'REST API',        desc: 'Built-in API server exposes RSM functions over HTTP to tools on the same machine, or on your network if you turn that on.' },
      { icon: '⚙', title: 'Multi-Server',    desc: 'Manage any number of game servers from a single RSM instance. Each server runs as an independent managed process.' },
      { icon: '📁', title: 'Server Profiles', desc: 'Store startup commands and working directories per server. Launch with one click every time.' },
      // To attach a screenshot to a specific feature tile, add:
      // img: 'images/screenshots/rsm-profiles.jpg'
    ],
  },

  // ── Ronin Vitals ─────────────────────────────────────────────────────────
  vitals: {
    id:       'private',
    name:     'Ronin Vitals',
    eyebrow:  'System Health',
    tagline:  'Automatically diagnose system health and performance issues.',
    icon:     '🩺',
    type:     'app',
    // no hero photo: a screenshot behind the title made both hard to read
    desc:     'Automatically diagnose system health and performance issues. Provides actionable insights and recommendations to keep your system running optimally.',
    platform: 'Windows 10 / 11',
    requires: 'Nothing extra. Asks for administrator rights only when a task needs them',
    version:  '0.5.0',
    size:     '~52 MB',
    download: 'https://github.com/PhonicSpider/Ronin-Vitals/releases/latest',
    github:   'https://github.com/PhonicSpider/Ronin-Vitals',
    screenshots: [
      { src: 'images/apps/vitals-home.webp', caption: 'Home: pick the area you want to check, or run a tool.', layout: 'full' },
      { src: 'images/apps/vitals-network-symptoms.webp', caption: 'Pick the symptom that matches what you see.', layout: 'grid' },
      { src: 'images/apps/vitals-wifi-card-guidance.webp', caption: 'Each check explains what it found and what to do.', layout: 'grid' },
      { src: 'images/apps/vitals-report.webp', caption: 'A report with one line per check, which you can save.', layout: 'full' },
      { src: 'images/apps/vitals-scan-options.webp', caption: 'Choose how to scan your PC.', layout: 'grid' },
      { src: 'images/apps/vitals-security-checks-run-every-check.webp', caption: 'Run every security check in one go.', layout: 'grid' },
      { src: 'images/apps/vitals-debloat.webp', caption: 'Debloat: nothing is ticked until you choose it.', layout: 'grid' },
      { src: 'images/apps/vitals-tech-mode-console.webp', caption: 'Tech Mode shows the commands behind each check.', layout: 'grid' },
    ],
    features: [
      { icon: '🩺', title: 'Health Checks', desc: 'Perform comprehensive health checks on your system to identify potential issues.' },
      { icon: '🛠', title: 'System Checks', desc: 'Run checks for parts of your system that aren\'t working correctly. Just choose the symptom that matches your issue and follow the guided steps.' },
      { icon: '⚡', title: 'Performance Monitoring', desc: 'Monitor CPU, RAM, and disk usage in real time to ensure optimal performance.' },
      { icon: '🤖', title: 'Automated Insights', desc: 'Receive actionable insights and recommendations based on system diagnostics.' },
      { icon: '🛡', title: 'System Security', desc: 'Scan your system for suspicious files/folders. See what suspicious tasks are running on your system, and even check for apps or executables that may be malicious' },
      { icon: '🧹', title: 'Debloating', desc: 'Easily remove unnecessary files and bloatware to keep your system clean and efficient.' },
    ],
  },

  // ── Ronin Portier ────────────────────────────────────────────────────────
  portier: {
    id:       'portier',
    name:     'Ronin Portier',
    eyebrow:  'Firewall Control',
    tagline:  'Manage Windows Firewall ports without touching the command line.',
    icon:     '🛡',
    type:     'app',
    img:      'images/screenshots/portier-overview.png',
    desc:     'Ronin Portier is a Windows desktop application for managing Windows Firewall rules. Browse and search every rule already on your system, see what process is actually listening on a port in real time, and save reusable port profiles for your game servers. It works standalone. The Ronin Citadel portal can also view, add, enable, disable and remove rules on a connected machine through Ronin Server Manager.',
    platform: 'Windows 10 / 11',
    requires: 'Administrator (self-contained exe)',
    version:  '2.0.1',
    size:     '~63 MB',
    // Fixed asset filename (not versioned) so this link never goes stale across releases —
    // same approach as Disk Manager below. Portier's release process publishes every version's
    // zip under this exact name in addition to a versioned copy for the Releases page itself.
    download: 'https://github.com/PhonicSpider/Ronin-Portier/releases/latest/download/Ronin_Portier.zip',
    github:   'https://github.com/PhonicSpider/Ronin-Portier',
    screenshots: [
      { src: 'images/screenshots/portier-overview.png', caption: 'The Firewall Rules tab: every rule on the system, with the live process using each port shown alongside it.', layout: 'full' },
      { src: 'images/screenshots/portier-ports.png',    caption: 'Portier Ports — just the profiles this app manages, separate from the noise of system rules.', layout: 'grid' },
      { src: 'images/screenshots/portier-search.png',   caption: 'Search by rule name, port number, or the process currently using a port.', layout: 'grid' },
    ],
    features: [
      { icon: '🔍', title: 'System-Wide Rule Browser',
        img: 'images/screenshots/portier-rules.png',
        desc: 'See every Windows Firewall rule on the system in one grid: name, direction, protocol, ports, profile, and the live process using it. Disabled and wildcard rules stay hidden until you ask to see everything.' },
      { icon: '🏯', title: 'Portier Ports',
        img: 'images/screenshots/portier-ports.png',
        desc: 'A dedicated tab scoped to just the profiles Portier manages, so your own game-server rules never get lost among hundreds of unrelated system entries.' },
      { icon: '🖥', title: 'Live Process Lookup',
        img: 'images/screenshots/portier-search.png',
        desc: 'Find a rule by name, by a specific port number (even one buried inside a range), or by the name of whatever process is currently bound to that port.' },
      { icon: '➕', title: 'Add & Edit Rules',
        img: 'images/screenshots/portier-addrule.png',
        desc: 'A contextual panel that becomes an Add form, an Edit form for a saved profile, or a read-only inspector, depending on what you select. Supports TCP/UDP and an optional outbound rule.' },
      { icon: '🛡', title: 'Foreign Rule Inspector',
        img: 'images/screenshots/portier-inspector.png',
        desc: "Select a rule Portier didn't create to inspect it, use it as a template for a new profile, or remove it. Removal always confirms first and names the process it would affect." },
      { icon: '⚠', title: 'Port Conflict Detection',
        img: 'images/screenshots/portier-conflict.png',
        desc: 'Before applying a new rule, Portier checks your requested ports against every existing rule and warns you about overlaps before anything changes.' },
    ],
  },

  // ── Ronin Disk Manager ───────────────────────────────────────────────────
  disk: {
    id:       'disk',
    name:     'Ronin Disk Manager',
    eyebrow:  'Storage Analysis',
    tagline:  'Scan, analyse, and reclaim disk space at machine speed.',
    icon:     '💾',
    type:     'app',
    img:      'images/screenshots/tree-view.png',
    desc:     'Ronin Disk Manager is a Windows desktop application for analysing and managing disk usage on your dedicated server. It reads the NTFS Master File Table (MFT) directly to scan a volume in seconds, visualises usage as a tree and treemap, finds duplicates and space hogs, and safely moves, copies, or cleans up files with a Recycle Bin default and dry-run previews.',
    platform: 'Windows 10 / 11',
    requires: 'Administrator (self-contained exe)',
    version:  '1.5.0',
    size:     '~150 MB',
    download: 'https://github.com/PhonicSpider/Ronin-Disk-Manager/releases/latest/download/RoninDiskManager.exe',
    github:   'https://github.com/PhonicSpider/Ronin-Disk-Manager',
    screenshots: [
      { src: 'images/cards/tree-view.webp', caption: 'Full disk tree view: every folder with its size, instantly.', layout: 'full' },
      // Optional wider walkthrough shots. Drop files in images/screenshots/ and uncomment:
      // { src: 'images/screenshots/disk-treemap.png', caption: 'Treemap with the age heatmap on: green is recent, red is old.', layout: 'grid' },
      // { src: 'images/screenshots/disk-cleanup.png', caption: 'Age-based cleanup previewing the files it would recycle.', layout: 'grid' },
    ],
    features: [
      { icon: '⚡', title: 'MFT Scanning',
        img: 'images/screenshots/disk-scan.png',
        desc: 'Instead of walking folders one by one, it opens the raw NTFS volume and streams the Master File Table through the USN journal (the technique WizTree uses), so a whole drive enumerates in seconds. Non-NTFS drives fall back to a fast recursive walk automatically.' },
      { icon: '🌲', title: 'Tree & Treemap',
        img: 'images/screenshots/disk-treemap.png',
        desc: 'Results load as a lazy, size-sorted tree with a proportion bar on every row, or as a squarified treemap you can drill into. Flip on the age heatmap to colour files from green (recent) to red (old) and find stale data at a glance.' },
      { icon: '🔍', title: 'Search & Analysis',
        img: 'images/screenshots/disk-analysis.png',
        desc: 'Search every fixed drive at once by name or wildcard, or use the analysis tabs: size by file extension, the largest files with a running free-space target, an empty-folders finder, and a duplicate finder that groups by size then confirms with a SHA-256 hash.' },
      { icon: '🧹', title: 'Age-Based Cleanup',
        img: 'images/screenshots/disk-cleanup.png',
        desc: 'Aim a rule at a folder with a pattern and an age, such as logs older than 30 days. Preview lists exactly what matches and its total size; Apply removes only those files and defaults to the Recycle Bin, so nothing is lost by mistake.' },
      { icon: '🗂', title: 'Safe File Operations',
        img: 'images/screenshots/disk-fileops.png',
        desc: 'Move, copy, or delete the selected item, with deletes going to the Recycle Bin by default. A WhatIf dry-run shows what would happen without changing anything, and a live preview shows the exact command before you run it.' },
      { icon: '🛠', title: 'Windows Tools',
        img: 'images/screenshots/disk-tools.png',
        desc: 'A built-in panel runs common Windows maintenance (CHKDSK, SFC, DISM, DNS and IP resets, Disk Cleanup, Memory Diagnostic) and streams the output live into the app console, so you do not need a separate admin terminal.' },
    ],
  },

  // ── Ronin Forge ──────────────────────────────────────────────────────────
  forge: {
    id:      'forge',
    name:    'Ronin Forge',
    eyebrow: 'Server Provisioning',
    tagline: 'Spin up a new game server in minutes, not hours.',
    icon:    '⚙',
    type:    'app',
    badge:   'Coming Soon',
    // img:  'images/cards/forge.jpg',
    desc:    'Ronin Forge automates the download and initial configuration of game server files. Pick a game, Forge fetches the correct server binary, generates a starting config, and optionally registers it in Ronin Server Manager so it is ready to launch.',
    platform: 'Windows 10 / 11',
    requires: '.NET 8 Runtime',
    version:  'In Development',
    screenshots: [],
    features: [
      { icon: '⬇', title: 'Auto-Download',    desc: 'Fetch the correct server binary for any supported game with one click. No hunting for the right SteamCMD arguments.' },
      { icon: '⚙', title: 'Config Editor',    desc: 'Edit server configuration files through a clean form interface. No manual INI or JSON editing required.' },
      { icon: '🎮', title: 'Game Library',     desc: 'Built-in support for Minecraft (Java & Bedrock), Ark, Space Engineers, and more — with new games added over time.' },
      { icon: '🔗', title: 'RSM Integration', desc: 'Newly provisioned servers can be registered directly in Ronin Server Manager and launched immediately.' },
      { icon: '📁', title: 'Managed Installs',desc: 'Forge tracks where each server is installed, making updates and reinstalls straightforward.' },
      { icon: '🔄', title: 'Update Support',  desc: 'Re-run Forge against an existing install to pull the latest server version without losing your config.' },
    ],
  },

  // ── Live Console ─────────────────────────────────────────────────────────
  console: {
    id:      'console',
    name:    'Live Console',
    eyebrow: 'Real-Time Output',
    tagline: "Your server's terminal, in the browser.",
    icon:    '⌨',
    type:    'feature',
    // img:  'images/cards/console.jpg',
    desc:    "The Live Console streams output from the game servers on an RSM-connected machine into the Ronin Citadel portal. Open the portal, choose your machine and click Console. No RDP or SSH needed.",
    screenshots: [
      // { src: 'images/screenshots/console-view.jpg', caption: 'Live console: real-time log streaming.', layout: 'full' },
    ],
    features: [
      { icon: '📡', title: 'Live Streaming',  desc: 'New log lines are pushed to your browser as they happen, with no polling delay.' },
      { icon: '🔎', title: 'Level Filter',    desc: 'Filter the output by log level to find warnings and errors quickly.' },
      { icon: '🖥', title: 'Server Labels',   desc: 'One view per machine, with each line labelled by the game server it came from.' },
      { icon: '📜', title: 'Recent History',  desc: 'Opening the console loads up to the last 200 lines from each server, so you can see what happened while you were away.' },
      { icon: '🔐', title: 'Role-Gated',      desc: 'Console access is limited to admins and owners.' },
      { icon: '🌐', title: 'No RDP Required', desc: "Access your server's console from any device, any browser, without installing anything or opening a remote desktop session." },
    ],
  },

  // ── CPU & RAM Monitor ────────────────────────────────────────────────────
  monitor: {
    id:      'monitor',
    name:    'CPU & RAM Monitor',
    eyebrow: 'Resource Monitoring',
    tagline: 'Know what your server is doing before players feel it.',
    icon:    '📊',
    type:    'feature',
    badge:   'Coming Soon',
    // img:  'images/cards/monitor.jpg',
    desc:    'Planned: live CPU and memory usage for each game server, shown in the Ronin Citadel portal. It is not in the portal yet. The Ronin Server Manager desktop app shows these gauges today.',
    screenshots: [
      // { src: 'images/screenshots/monitor-sidebar.jpg', caption: 'Persistent sidebar showing live CPU and RAM bars for all managed servers.', layout: 'full' },
    ],
    features: [
      { icon: '📊', title: 'Live Metrics',       desc: 'Planned: CPU and RAM figures sent from the machine that hosts your servers.' },
      { icon: '🖥', title: 'Per-Server Stats',   desc: 'Planned: separate figures for each game server, so you can compare them.' },
    ],
  },

  // ── Role-Based Access ────────────────────────────────────────────────────
  roles: {
    id:      'roles',
    name:    'Role-Based Access',
    eyebrow: 'Access Control',
    tagline: 'Every team member gets exactly the access they need.',
    icon:    '🔐',
    type:    'feature',
    // img:  'images/cards/roles.jpg',
    desc:    "Ronin Citadel has four roles: viewer, community admin, admin and owner. Each one includes what the roles below it can do, and the portal checks your role on the server for every action.",
    screenshots: [
      // { src: 'images/screenshots/roles-matrix.jpg', caption: 'Role permissions matrix — set exactly what each role can see and do.', layout: 'full' },
    ],
    features: [
      { icon: '👑', title: 'Owner Role',           desc: 'Everything admins can do, plus adding and deleting machines, managing agent tokens and changing member roles.' },
      { icon: '🔧', title: 'Admin Role',           desc: 'Live console, firewall rules, Ronin Server Manager restart, and inviting or removing members.' },
      { icon: '👥', title: 'Community Admin',      desc: 'Can see the game server list and check Ronin Server Manager status.' },
      { icon: '👁', title: 'Viewer Role',          desc: 'Can sign in to the organization and manage their own account. No server list, console or firewall.' },
      { icon: '🎛', title: 'Clear Limits',         desc: 'Controls your role cannot use are dimmed, and say which role they need.' },
      { icon: '⚡', title: 'Instant Effect',       desc: 'Role changes apply without a restart.' },
    ],
  },

  // ── Two-Factor Authentication ────────────────────────────────────────────
  '2fa': {
    id:      '2fa',
    name:    'Two-Factor Authentication',
    eyebrow: 'Security',
    tagline: 'A stolen password is not enough to get in.',
    icon:    '🔑',
    type:    'feature',
    // img:  'images/cards/2fa.jpg',
    desc:    'Ronin Citadel supports TOTP two-factor authentication on every account. Turn it on in settings, and signing in takes your password plus a time-based code from an authenticator app.',
    screenshots: [
      // { src: 'images/screenshots/2fa-setup.jpg', caption: 'QR code setup — scan with any TOTP authenticator app in under a minute.', layout: 'grid' },
      // { src: 'images/screenshots/2fa-login.jpg', caption: 'Login flow — password then 30-second TOTP code.', layout: 'grid' },
    ],
    features: [
      { icon: '🔑', title: 'TOTP Standard',    desc: 'Uses RFC 6238 time-based one-time passwords, compatible with Google Authenticator, Authy, Microsoft Authenticator, and any TOTP app.' },
      { icon: '📱', title: 'QR Code Setup',    desc: 'Scan a QR code from the portal settings page to link your authenticator app in under a minute.' },
      { icon: '🕐', title: '30-Second Codes',  desc: 'Codes rotate every 30 seconds. Even if one is intercepted, it is useless within half a minute.' },
      { icon: '🚫', title: 'Rate-Limited',desc: 'Sign-in is rate-limited, and repeated failed attempts lock that account or address for a while.' },
      { icon: '🔒', title: 'Argon2 Passwords', desc: 'Passwords are hashed with Argon2, the winner of the Password Hashing Competition. Far stronger than bcrypt.' },
      { icon: '🔄', title: 'Recovery Codes',  desc: 'One-time backup codes are generated at 2FA setup. Store them safely to regain access if your authenticator is lost.' },
    ],
  },

  // ── Team Management ──────────────────────────────────────────────────────
  team: {
    id:      'team',
    name:    'Team Management',
    eyebrow: 'Community Tools',
    tagline: 'Your whole server team, managed in one place.',
    icon:    '👥',
    type:    'feature',
    // img:  'images/cards/team.jpg',
    desc:    "Ronin Citadel's team management tools let you build and maintain your community admin structure directly from the portal. Invite members, assign roles, revoke access. No config files, no restarts.",
    screenshots: [
      // { src: 'images/screenshots/team-list.jpg',   caption: 'Team member directory: names and roles.', layout: 'grid' },
      // { src: 'images/screenshots/team-invite.jpg', caption: 'Invite flow — generate a link, assign a role, set expiry.', layout: 'grid' },
    ],
    features: [
      { icon: '📨', title: 'Invite System',       desc: 'Invite new team members by email. Invite links expire after 7 days.' },
      { icon: '🎭', title: 'Role Assignment',      desc: 'Choose viewer, community admin or admin when you invite someone. The owner can change roles later.' },
      { icon: '⚡', title: 'Instant Changes',     desc: "Adding, removing, or changing a member's role takes effect immediately without any restart or cache flush." },
      { icon: '📋', title: 'Member Directory',    desc: 'See all team members and their roles in a single list. Know who has access to what at a glance.' },
      { icon: '🚫', title: 'Quick Revoke',        desc: "Admins and owners can remove a member's access at once. Useful when a community admin leaves or causes problems." },
      { icon: '📈', title: 'Scales with Your Team',desc: 'Whether you have two admins or twenty, the same interface manages them all. No per-member config files.' },
    ],
  },

  // ── Remote Access ────────────────────────────────────────────────────────
  remote: {
    id:      'remote',
    name:    'Remote Access',
    eyebrow: 'Anywhere Access',
    tagline: 'Manage your server from your phone, your laptop, anywhere.',
    icon:    '🌐',
    type:    'feature',
    // img:  'images/cards/remote.jpg',
    desc:    'Ronin Citadel is a web portal served over HTTPS. Reach it from any device and location with a browser and your sign-in details. Ronin Server Manager connects outward to the portal, so your machine needs no open inbound ports.',
    screenshots: [
      // { src: 'images/screenshots/remote-mobile.jpg', caption: 'Full portal access from a mobile browser — no app install required.', layout: 'grid' },
      // { src: 'images/screenshots/remote-https.jpg',  caption: 'HTTPS with a proper TLS cert — every request encrypted end-to-end.', layout: 'grid' },
    ],
    features: [
      { icon: '🔒', title: 'HTTPS Encrypted',  desc: 'All portal traffic is encrypted with TLS. Your credentials and commands are never sent in plaintext.' },
      { icon: '📱', title: 'Any Device',        desc: "Works in any modern browser on desktop, tablet, or mobile. Responsive layout adapts to whatever screen you're on." },
      { icon: '🌍', title: 'No VPN Required',  desc: "The portal is reached over standard HTTPS. Your team members don't need to install or configure a VPN client." },
      { icon: '⚡', title: 'Rate-Limited Login',desc: 'The login endpoint is rate-limited per IP. Brute force attacks get blocked automatically.' },
      { icon: '🏠', title: 'No Port Forwarding', desc: 'The agent on your machine dials out to the portal, so you open no inbound ports for it.' },
      { icon: '🔑', title: 'JWT + Refresh',    desc: 'Short-lived JWT access tokens with secure refresh token rotation. Sessions expire automatically and cannot be replayed after logout.' },
    ],
  },
};
