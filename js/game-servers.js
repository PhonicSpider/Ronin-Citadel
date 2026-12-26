// Which buttons a game server gets, by its state and the person's role. The
// dashboard view draws them; the portal relay enforces the same roles.

(function () {
  // Buttons for one server. The relay allows these to admins and owners only.
  function serverControls(server, role) {
    if (!server?.rsm_id || (role !== 'admin' && role !== 'owner')) return [];
    const status = String(server.status || '').toLowerCase();
    if (status === 'online')   return ['stop', 'restart', 'command'];
    if (status === 'starting') return ['stop', 'restart'];
    if (status === 'unreachable') return [];   // the agent could not report it
    return ['start'];
  }
  window.RC_serverControls = serverControls;
})();
