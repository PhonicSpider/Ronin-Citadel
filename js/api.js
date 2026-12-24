// ── Ronin Citadel — shared API & auth utilities ───────────────────────────────
// Change API_BASE to '' when frontend and backend are on the same origin (prod).
const API_BASE = '';

// Dev mode — bypasses auth redirect with a mock user so the portal UI can be
// browsed without a running backend.
//
// Automatically ON when served from localhost or 127.0.0.1 (http-server, etc.).
// Never active on any other hostname, so production is safe without extra config.
// Override: localStorage.setItem('rc_dev_mode', 'false') to force-disable locally.
const _isLocal  = ['localhost', '127.0.0.1', '::1'].includes(location.hostname);
const _override = localStorage.getItem('rc_dev_mode');
const DEV_MODE  = _override !== null ? _override === 'true' : _isLocal;
const _DEV_USER = { id: 'dev-0', username: 'dev', email: 'dev@ronin.local', role: 'admin' };

const RC = (() => {
  const USER_KEY = 'rc_user';
  // Non-secret "a sign-in exists in this browser" flag, so public pages know to
  // check the session (from any tab, or on a later visit).
  const HINT_KEY = 'rc_signed_in';

  // The access token lives only in JS memory for the lifetime of the page.
  // It is never written to sessionStorage/localStorage where XSS could steal it.
  // On reload this is null; requireAuth() then transparently refreshes via the
  // HttpOnly refresh cookie, which does survive a reload.
  let _accessToken = null;

  function getToken() { return _accessToken; }
  function getUser()  {
    try { return JSON.parse(sessionStorage.getItem(USER_KEY)); } catch { return null; }
  }

  function setSession(accessToken, user) {
    _accessToken = accessToken ?? null;
    // The user object is display data (username, email) — not a secret — so it
    // may live in sessionStorage for cheap reads across same-tab navigations.
    sessionStorage.setItem(USER_KEY, JSON.stringify(user));
    localStorage.setItem(HINT_KEY, '1');
  }

  function clearSession() {
    _accessToken = null;
    sessionStorage.removeItem(USER_KEY);
    localStorage.removeItem(HINT_KEY);
  }

  function tokenIsAlive(token) {
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      return payload.exp * 1000 > Date.now() + 10_000; // 10 s buffer
    } catch { return false; }
  }

  // One refresh at a time per page: several calls that hit a 401 together share
  // the same request instead of each rotating the session cookie.
  let _refreshing = null;

  function refresh() {
    if (!_refreshing) {
      _refreshing = (async () => {
        try {
          const res = await fetch(`${API_BASE}/api/auth/refresh`, {
            method: 'POST',
            credentials: 'include',
          });
          if (!res.ok) return null;
          const data = await res.json();
          setSession(data.accessToken, data.user);
          return data;
        } catch { return null; }
      })().finally(() => { _refreshing = null; });
    }
    return _refreshing;
  }

  // The server ended this session (signed out from another device, password
  // changed, idle too long, or revoked as a precaution). Drop local state and go
  // to sign-in with an explanation instead of leaving a half-working page.
  function sessionEnded() {
    clearSession();
    if (DEV_MODE) return;
    const redirect = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.href = '/login?reason=ended&redirect=' + redirect;
  }

  // Synthetic response for when the backend is unreachable.
  function _netErr() {
    return {
      ok: false,
      status: 0,
      json: async () => ({ error: 'Network error — backend unreachable.' }),
    };
  }

  // Fetch with auth — auto-refreshes once on 401.
  async function apiFetch(path, options = {}) {
    const token = getToken();
    const makeHeaders = (t) => ({
      'Content-Type': 'application/json',
      ...(t ? { Authorization: `Bearer ${t}` } : {}),
      ...(options.headers ?? {}),
    });

    let res;
    try {
      res = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers: makeHeaders(token),
        credentials: 'include',
      });
    } catch { return _netErr(); }

    // Only a 401 that says the credential is the problem is worth a refresh. Any
    // other 401 (e.g. "current password is incorrect") is a real answer, and
    // retrying it would submit the request twice.
    if (res.status === 401 && ['auth_required', 'session_ended'].includes((await res.clone().json().catch(() => null))?.code)) {
      const refreshed = await refresh();
      if (!refreshed) { sessionEnded(); return res; }
      try {
        res = await fetch(`${API_BASE}${path}`, {
          ...options,
          headers: makeHeaders(refreshed.accessToken),
          credentials: 'include',
        });
      } catch { return _netErr(); }
    }

    return res;
  }

  async function logout() {
    try {
      await fetch(`${API_BASE}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      });
    } catch {}
    clearSession();
    window.location.href = '/login';
  }

  // Call on every protected page. Runs the callback with the user object if
  // authenticated, otherwise redirects to login.
  async function requireAuth(onUser) {
    if (DEV_MODE) { onUser(_DEV_USER); return; }

    const token = getToken();
    if (token && tokenIsAlive(token)) {
      const user = getUser();
      if (user) { onUser(user); return; }
    }

    const refreshed = await refresh();
    if (refreshed) { onUser(refreshed.user); return; }

    clearSession();
    const redirect = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.href = '/login?redirect=' + redirect;
  }

  // Non-redirecting auth check — returns the user object if logged in, null otherwise.
  // Use on public pages that have optional auth (e.g. accept-invite.html).
  async function tryAuth() {
    if (DEV_MODE) return _DEV_USER;
    const token = getToken();
    if (token && tokenIsAlive(token)) return getUser();
    const refreshed = await refresh();
    return refreshed?.user ?? null;
  }

  const hasSignedInHint = () => localStorage.getItem(HINT_KEY) === '1';

  return { hasSignedInHint, API_BASE, DEV_MODE, getToken, getUser, setSession, clearSession, refresh, apiFetch, logout, requireAuth, tryAuth };
})();
