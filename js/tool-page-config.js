/* tool-page-config.js — Ronin Citadel shared identity for the app pages
   The text of each page lives in data/tools.json.                                   */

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
