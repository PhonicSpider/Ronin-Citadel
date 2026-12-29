// Which buttons a game server gets, by its state and what the person may do. The
// dashboard view draws them; the portal relay enforces the same permissions.

(function () {
  function serverControls(server, permissions = []) {
    if (!server?.rsm_id) return [];
    const power = permissions.includes('servers.power');
    const command = permissions.includes('console.command');
    const status = String(server.status || '').toLowerCase();
    if (status === 'online')   return [...(power ? ['stop', 'restart'] : []), ...(command ? ['command'] : [])];
    if (status === 'starting') return power ? ['stop', 'restart'] : [];
    if (status === 'unreachable') return [];   // the agent could not report it
    return power ? ['start'] : [];
  }
  window.RC_serverControls = serverControls;
})();
