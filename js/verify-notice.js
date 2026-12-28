/* verify-notice.js — shown where an action needs a confirmed email address:
   the server's explanation and a button that sends the link again.           */
window.RC_verify = {
  show(box, message) {
    const text = document.createElement('span');
    text.textContent = message;
    const again = document.createElement('button');
    again.type = 'button';
    again.className = 'btn btn-ghost';
    again.textContent = 'Send the link again';
    again.addEventListener('click', async () => {
      again.disabled = true;
      const res = await RC.apiFetch('/api/auth/resend-verification', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      text.textContent = data.message ?? data.error ?? 'The link could not be sent.';
      again.disabled = false;
    });
    box.replaceChildren(text, again);
    box.style.display = 'flex';
    box.style.flexWrap = 'wrap';
    box.style.gap = '8px';
  },
};
