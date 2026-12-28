/* signed-in.js — for the sign-in page. Someone who is already signed in goes
   straight on instead of being shown the form again.                          */
window.RC_signedIn = {
  async forward({ RC, redirect, safeRedirect, landing, go }) {
    if (!RC.hasSignedInHint() || !(await RC.tryAuth())) return;
    go(safeRedirect(redirect) ? redirect : await landing());
  },
};
