// The PC health panel on a machine's overview. Server Manager does the checking;
// this asks once when the overview is opened (and on "Check again") and lists the
// answer, worst first. Nothing is kept: leaving the machine drops it.

(function () {
  'use strict';

  const ORDER = ['problem', 'warn', 'unknown', 'ok'];
  const WORDS = { problem: 'Problem', warn: 'Warning', unknown: 'Unknown', ok: 'OK' };
  const NAMES = {
    'disk-space': 'Disk space', 'disk-health': 'Disk health', memory: 'Memory', restart: 'Restart waiting',
    sleep: 'Sleep', firewall: 'Firewall', 'unexpected-shutdown': 'Unexpected shutdowns', 'windows-support': 'Windows support', 'network-link': 'Network link',
  };

  let state = null;     // { machineId, available, report?, refused?, error?, busy? }

  const worstFirst = (checks) => [...checks].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
  const current = (machineId) => (state?.machineId === machineId ? snapshot(state) : null);
  const snapshot = ({ machineId: _, ...rest }) => rest;
  const forget = () => { state = null; };

  // `ask` returns the portal's answer. Resolves once there is something to draw.
  async function load(machineId, ask, again = false) {
    if (state?.machineId === machineId && (state.busy || !again)) return;
    const mine = state = { ...(state?.machineId === machineId ? state : { machineId }), busy: true };
    let next;
    try {
      next = await ask();
    } catch (err) {
      next = { available: true, error: err.message || 'Could not get the health report.' };
    }
    if (state === mine) state = { machineId, ...next };
  }

  // `ui` is the dashboard's own element helpers; all text goes in as text nodes.
  function card(machineId, ui, onAgain) {
    const { el, button } = ui;
    const found = current(machineId);
    if (!found?.available) return null;
    const rows = found.report ? worstFirst(found.report.checks).map((check) => el('li', `health-row is-${check.state}`,
      el('span', 'health-state', WORDS[check.state] ?? check.state),
      el('span', 'health-name', NAMES[check.id] ?? check.id),
      el('span', 'health-summary', check.summary))) : [];
    const message = found.refused?.message ?? found.error
      ?? (found.report ? (rows.length ? null : 'Server Manager reported no checks.') : 'Checking this PC…');
    const again = button('btn btn-ghost', found.busy ? 'Checking…' : 'Check again', onAgain, 'health-again');
    again.disabled = Boolean(found.busy);
    return el('div', 'card ov-health',
      el('div', 'card-title', 'PC health'),
      message ? el('p', 'dim', message) : null,
      rows.length ? el('ul', 'health-list', ...rows) : null,
      el('div', 'health-foot',
        found.report ? el('span', 'dim', `Checked ${new Date(found.report.checkedAt).toLocaleString()}`) : null,
        again));
  }

  window.RC_health = { load, current, forget, card, worstFirst };
}());
