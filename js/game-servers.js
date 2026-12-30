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

  // ARK: Survival Ascended cannot save until it has loaded, shows Online before
  // then, and a stop from the portal does not ask first. Nothing tells the portal
  // when loading is over, so the note stays while the server runs.
  window.RC_serverNote = (server) => {
    const status = String(server?.status || '').toLowerCase();
    if (server?.game !== 'ark-survival-ascended' || (status !== 'online' && status !== 'starting')) return null;
    return 'ARK takes about 2 to 3 minutes to load after starting, sometimes longer, and shows Online before it is done. '
      + 'It cannot save until the console says “advertising for join”. Stopping or restarting it from Citadel before then '
      + 'closes it without saving, and Citadel does not ask first. Saving on stop needs Server Manager 1.12.8-beta or newer.';
  };
})();
