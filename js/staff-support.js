// staff-support.js — an organization's support record and the payment reviews, for
// Citadel staff. The backend decides what each person may see or do; a section it
// does not send is not drawn. All text goes in as text, never as markup.

(function () {
  'use strict';

  const byId = (id) => document.getElementById(id);

  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
    return node;
  }

  const when = (iso) => (iso ? new Date(iso).toLocaleString() : '—');
  const day = (iso) => (iso ? new Date(iso).toLocaleDateString() : '—');
  const money = (cents, currency) => `${(cents / 100).toFixed(2)} ${String(currency ?? 'usd').toUpperCase()}`;
  const KINDS = {
    card_declined: 'Card reported lost, stolen or suspect', repeated_failures: 'Repeated failed payments',
    dispute: 'Payment disputed', fraud_warning: 'Fraud warning from the card network',
    duplicate_subscription: 'Second subscription', orphan_subscription: 'Subscription for a removed organization',
    customer_mismatch: 'Subscription from the wrong customer', unknown_price: 'Unknown price',
    refund_unconfirmed: 'Refund not confirmed', invoice_not_voided: 'Unpaid invoice could not be withdrawn',
  };

  function table(headings, rows) {
    if (!rows.length) return el('div', 'st-empty', 'None.');
    return el('div', 'st-table-wrap', el('table', 'st-table',
      el('thead', '', el('tr', '', ...headings.map((h) => el('th', '', h)))),
      el('tbody', '', ...rows.map((cells) => el('tr', '', ...cells.map((c) => el('td', '', c ?? '')))))));
  }

  function field(label, input) {
    input.setAttribute('aria-label', label);
    return el('label', '', `${label} `, input);
  }

  function input(type, className = 'field-input') {
    const node = el('input', className);
    node.type = type;
    if (type === 'password') node.autocomplete = 'current-password';
    return node;
  }

  // One form: its button is off while the request is out.
  function form(fields, label, send) {
    const button = el('button', 'btn btn-ghost btn-sm', label);
    button.type = 'submit';
    const node = el('form', 'bill-form', ...fields, button);
    node.addEventListener('submit', async (e) => {
      e.preventDefault();
      button.disabled = true;
      try { await send(); } finally { button.disabled = false; }
    });
    return node;
  }

  async function run(tools, work, done, again) {
    try {
      await work();
      tools.note('success', done);
      await again();
    } catch (err) {
      tools.note('error', err.message);
    }
  }

  const post = (body, method = 'POST') => ({ method, body: JSON.stringify(body) });

  // ── Parts of one organization ──────────────────────────────────────────────
  function refundForm(invoice, tools, again) {
    const left = invoice.amountPaid - invoice.amountRefunded;
    if (left <= 0) return '';
    const amount = input('number');
    amount.min = '0.01'; amount.step = '0.01'; amount.value = (left / 100).toFixed(2); amount.required = true;
    const reason = input('text'); reason.required = true; reason.minLength = 3;
    const password = input('password'); password.required = true;
    // One id for this form, so pressing twice can never refund twice.
    let requestId = crypto.randomUUID();
    const open = el('details', '', el('summary', '', 'Refund'),
      form([field('Amount ($)', amount), field('Reason', reason), field('Your password', password)], 'Refund', () => {
        if (!window.confirm(`Refund ${money(Math.round(Number(amount.value) * 100), invoice.currency)} to this customer? This cannot be undone.`)) return null;
        return run(tools, async () => {
          try {
            await tools.api(`/api/staff/billing/invoices/${encodeURIComponent(invoice.id)}/refund`, post({
              requestId, amount: Math.round(Number(amount.value) * 100), reason: reason.value, password: password.value,
            }));
          } catch (err) {
            if (/refused the refund/.test(err.message)) requestId = crypto.randomUUID();
            throw err;
          }
        }, 'Refunded.', again);
      }));
    return open;
  }

  function noteForm(id, tools, again) {
    const body = el('textarea', 'field-input');
    body.rows = 3; body.maxLength = 4000; body.required = true;
    const outcome = input('text'); outcome.maxLength = 1000;
    return form([field('Note', body), field('Outcome (optional)', outcome)], 'Save note', () => run(tools,
      () => tools.api(`/api/staff/orgs/${encodeURIComponent(id)}/notes`, post({ body: body.value, outcome: outcome.value || undefined })),
      'Note saved.', again));
  }

  function pauseForm(id, paused, tools, again) {
    const reason = input('text'); reason.required = true; reason.minLength = 3;
    const password = input('password'); password.required = true;
    return form([field('Reason', reason), field('Your password', password)], paused ? 'Allow buying again' : 'Pause buying',
      () => run(tools, () => tools.api(`/api/staff/billing/orgs-by-id/${encodeURIComponent(id)}/buying`,
        post({ paused: !paused, reason: reason.value, password: password.value }, 'PUT')),
      paused ? 'Buying allowed.' : 'Buying paused. Nothing else changed.', again));
  }

  function draw(box, data, tools, again) {
    const parts = [el('h3', '', data.org.removed ? `${data.org.name} (removed; records kept)` : 'Support record')];
    const id = data.org.id;
    const b = data.billing;
    if (b) {
      parts.push(el('div', 'st-meta', `Plan: ${b.plan} · ${b.status}${b.pastDueSince ? ` · payment due since ${day(b.pastDueSince)}` : ''}`
        + (b.buyingPausedAt ? ` · buying paused: ${b.buyingPausedReason}` : '')
        + (data.usage ? ` · ${data.usage.machines} PCs, ${data.usage.members} people in use` : '')));
    }
    if (data.can.review && !data.org.removed) parts.push(pauseForm(id, Boolean(b?.buyingPausedAt), tools, again));
    if (data.payments) {
      parts.push(el('h3', '', 'Payments'), table(['Date', 'Plan', 'Included', 'Amount', 'State', 'Refunded', ''],
        data.payments.map((p) => [day(p.date), `${p.plan}${p.period ? `, ${p.period}` : ''}`,
          p.people ? `${p.people} people, ${p.pcs} PCs` : '—', money(p.amountDue, p.currency), p.status,
          p.amountRefunded ? money(p.amountRefunded, p.currency) : '', data.can.refund ? refundForm(p, tools, again) : ''])));
    }
    if (data.failures) {
      parts.push(el('h3', '', 'Failed payments'), table(['When', 'Card', 'Told to the customer', 'Real code'],
        data.failures.map((f) => [when(f.date), f.last4 ? `${f.card ?? 'card'} ${f.last4}` : '', `${f.reason}. ${f.next}.`,
          el('span', '', f.codes ? [f.codes.decline, f.codes.error, f.codes.outcomeReason].filter(Boolean).join(', ') : 'not shown to your role',
            f.doNotTellCustomer ? el('strong', '', ' Do not tell the customer.') : '')])));
    }
    if (data.reviews) {
      parts.push(el('h3', '', 'Payment reviews'), table(['When', 'What', 'State', 'Resolution'],
        data.reviews.map((r) => [when(r.date), KINDS[r.kind] ?? r.kind, r.status, r.resolution ? `${r.resolution} (${r.closedBy})` : ''])));
    }
    parts.push(el('h3', '', 'Server history'), table(['PC', 'Server', 'Game', 'Server Manager', 'First seen', 'Last seen', 'Gone'],
      data.serverHistory.map((s) => [s.machine, s.name, s.game ?? '—', s.appVersion ?? '—', day(s.firstSeen), day(s.lastSeen),
        s.goneAt ? `${day(s.goneAt)}, ${({ removed_in_citadel: 'removed in Citadel', gone_from_list: "gone from Server Manager's list", machine_removed: 'PC removed' })[s.goneReason] ?? ''}` : ''])));
    if (data.notes) {
      parts.push(el('h3', '', 'Notes'), table(['When', 'Who', 'Note', 'Outcome'],
        data.notes.map((n) => [when(n.date), n.writer, n.body, n.outcome ?? ''])));
      if (data.can.note && !data.org.removed) parts.push(noteForm(id, tools, again));
    }
    box.replaceChildren(...parts);
  }

  let showing = null;   // the organization asked for last

  async function org(box, id, tools) {
    showing = id;
    try {
      const data = await tools.api(`/api/staff/orgs/${encodeURIComponent(id)}/support`);
      if (showing === id) draw(box, data, tools, () => org(box, id, tools));
    } catch (err) {
      tools.note('error', err.message);
    }
  }

  // ── Removed organizations ──────────────────────────────────────────────────
  async function removed(tools) {
    const box = byId('orgRemoved');
    const search = input('search');
    const list = el('div', '');
    const find = async () => {
      try {
        const { orgs } = await tools.api(`/api/staff/removed-orgs?q=${encodeURIComponent(search.value.trim())}`);
        list.replaceChildren(table(['Name', 'Removed', ''], orgs.map((o) => {
          const open = el('button', 'btn btn-ghost btn-sm', 'Open records');
          open.type = 'button';
          open.addEventListener('click', () => {
            byId('orgDetail').replaceChildren();
            org(byId('orgSupport'), o.id, tools);
            byId('orgSupport').scrollIntoView({ block: 'start' });
          });
          return [o.name, day(o.removed), open];
        })));
      } catch (err) {
        tools.note('error', err.message);
      }
    };
    box.replaceChildren(el('details', '', el('summary', '', 'Removed organizations with records still kept'),
      form([field('Name', search)], 'Search', find), list));
    box.querySelector('details').addEventListener('toggle', (e) => { if (e.target.open) find(); });
  }

  // ── Payment reviews ────────────────────────────────────────────────────────
  async function reviews(tools) {
    const box = byId('billReviews');
    if (!tools.show) { box.replaceChildren(); return; }
    try {
      const data = await tools.api('/api/staff/reviews');
      box.replaceChildren(el('h3', '', `Payment reviews (${data.open} open)`),
        table(['When', 'Organization', 'What', 'Card', 'Code', 'Close'], data.cases.map((c) => {
          const resolution = input('text'); resolution.required = true; resolution.minLength = 3;
          const link = el('a', '', c.org ?? 'unknown');
          if (c.orgId) {
            link.href = '#';
            link.dataset.open = 'org';
            link.dataset.id = c.orgId;
          }
          return [when(c.date), link, KINDS[c.kind] ?? c.kind, c.last4 ?? '', c.code ?? c.outcome ?? '',
            form([field('What was done', resolution)], 'Close', () => run(tools,
              () => tools.api(`/api/staff/reviews/${encodeURIComponent(c.id)}/close`, post({ resolution: resolution.value })),
              'Case closed.', () => reviews(tools)))];
        })));
    } catch (err) {
      tools.note('error', err.message);
    }
  }

  window.RC_staffSupport = { org, removed, reviews };
}());
