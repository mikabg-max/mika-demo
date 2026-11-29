import { formatCents, pendingApprovals, type Actor, type AuditEntry, type RefundDetail, type RefundView } from '../platform/index.js';
import { Html, html } from './html.js';

export interface PageCtx {
  actor?: Actor;
  csrf?: string;
  active?: 'refunds' | 'new' | 'audit';
}

export type StatusFilter = 'all' | 'pending' | 'approved' | 'rejected';

const dateFmt = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });
const dayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const when = (iso: string) => dateFmt.format(new Date(iso));
const day = (iso: string) => dayFmt.format(new Date(iso));
const roleName = (r: string) => (r === 'manager' ? 'Manager' : r === 'compliance' ? 'Compliance' : r === 'agent' ? 'Agent' : r);

const ICONS = {
  refund: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  shield: '<path d="M12 3 5 6v5c0 4.5 3 8.5 7 10 4-1.5 7-5.5 7-10V6z"/><path d="m9 12 2 2 4-4"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.5 2.5L16 9.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17.5v.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>',
} as const;
const icon = (name: keyof typeof ICONS) => new Html(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`);

const initials = (nameOrEmail: string) => {
  const base = nameOrEmail.includes('@') ? nameOrEmail.split('@')[0]!.replace(/[._-]+/g, ' ') : nameOrEmail;
  const parts = base.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')).toUpperCase() || '?';
};
const hue = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 6;
const avatar = (nameOrEmail: string, cls = '') => html`<span class="avatar av${hue(nameOrEmail)} ${cls}">${initials(nameOrEmail)}</span>`;
const statusPill = (s: string) => html`<span class="pill ${s}"><span class="dot ${s}"></span>${s}</span>`;

export function layout(title: string, ctx: PageCtx, body: Html, bodyClass = ''): string {
  const a = ctx.actor;
  const nav = a
    ? html`<nav class="nav"><div class="nav-in">
        <a class="brand" href="/refunds"><span class="mark">${icon('refund')}</span>Refunds</a>
        <div class="nav-links">
          <a href="/refunds" class="${ctx.active === 'refunds' ? 'on' : ''}">Requests</a>
          ${a.roles.includes('agent') || a.roles.includes('manager') ? html`<a href="/refunds/new" class="${ctx.active === 'new' ? 'on' : ''}">New request</a>` : ''}
          ${a.roles.includes('compliance') ? html`<a href="/audit" class="${ctx.active === 'audit' ? 'on' : ''}">Audit log</a>` : ''}
        </div>
        <div class="who">
          <div class="who-text"><b>${a.email}</b><span>${a.roles.map(roleName).join(' · ')}</span></div>
          ${avatar(a.email)}
          <form method="post" action="/logout"><input type="hidden" name="_csrf" value="${ctx.csrf}"><button class="btn ghost" type="submit">Sign out</button></form>
        </div>
      </div></nav>`
    : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${html`${title}`} · Refunds</title><link rel="preload" href="/static/inter.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/static/app.css"></head><body class="${bodyClass}">${nav}<main>${body}</main></body></html>`;
}

export function landingPage(): string {
  const feature = (ic: keyof typeof ICONS, color: string, title: string, text: string) =>
    html`<div class="feature"><div class="ic ${color}">${icon(ic)}</div><b>${title}</b><p>${text}</p></div>`;
  return layout(
    'Sign in',
    {},
    html`<section class="hero">
      <span class="mark lg">${icon('refund')}</span>
      <h1>Refunds, approved<br><span class="grad">the right way.</span></h1>
      <p class="sub">Request, approve and audit customer refunds, with the controls built in.</p>
      <a class="btn lg" href="/login">Sign in with Okta</a>
      <p class="fine">${icon('lock')}Single sign-on through your company Okta account</p>
      <div class="features">
        ${feature('person', 'blue', 'Identity', 'Okta sign-in. Your groups decide what you can do.')}
        ${feature('eye', 'purple', 'Data permissions', 'Your team’s refunds only. SSNs stay masked.')}
        ${feature('checkCircle', 'green', 'Approvals', 'Manager and compliance sign-off above set limits.')}
        ${feature('doc', 'orange', 'Audit', 'Every action and refusal, recorded for good.')}
      </div>
    </section>`,
    'landing',
  );
}

export function forbiddenPage(email: string, reason: string): string {
  return layout(
    'No access',
    {},
    html`<div class="card center-card">
      <div class="ic red">${icon('lock')}</div>
      <h1>No access</h1>
      <p class="sub">${reason}</p>
      <div class="notice">${icon('info')}<span>Signed in as <b>${email}</b>. Ask an Okta admin to add you to a refunds- group.</span></div>
      <p class="mt"><a class="btn secondary" href="/logout">Sign out of Okta</a></p>
    </div>`,
    'landing',
  );
}

export function messagePage(ctx: PageCtx, title: string, message: string, kind: 'err' | 'warn' = 'err'): string {
  return layout(
    title,
    ctx,
    html`<div class="card center-card">
      <div class="ic ${kind === 'err' ? 'red' : 'orange'}">${icon(kind === 'err' ? 'alert' : 'info')}</div>
      <h1>${title}</h1>
      <p class="sub">${message}</p>
      <a class="btn secondary" href="${ctx.actor ? '/refunds' : '/'}">${ctx.actor ? 'Back to requests' : 'Back to start'}</a>
    </div>`,
  );
}

function approvalChips(r: RefundView): Html {
  if (r.requiredApprovals.length === 0) return html`<span class="chip done">${icon('check')}Auto</span>`;
  const waiting = new Set(pendingApprovals(r));
  return html`<span class="chips">${r.requiredApprovals.map((role) => {
    const dec = r.decisions.find((d) => d.role === role);
    const cls = dec?.decision === 'reject' ? 'no' : dec ? 'done' : '';
    return html`<span class="chip ${cls}">${dec?.decision === 'reject' ? icon('x') : dec ? icon('check') : waiting.has(role) && r.status === 'pending' ? icon('clock') : ''}${roleName(role)}</span>`;
  })}</span>`;
}

export function listPage(ctx: PageCtx, refunds: RefundView[], scope: string, canCreate: boolean, filter: StatusFilter = 'all'): string {
  const count = (s: string) => refunds.filter((r) => r.status === s).length;
  const approvedTotal = refunds.filter((r) => r.status === 'approved').reduce((a, r) => a + r.amountCents, 0);
  const shown = filter === 'all' ? refunds : refunds.filter((r) => r.status === filter);
  const seg = (f: StatusFilter, label: string) => html`<a href="/refunds${f === 'all' ? '' : `?status=${f}`}" class="${filter === f ? 'on' : ''}">${label}</a>`;
  return layout(
    'Refunds',
    { ...ctx, active: 'refunds' },
    html`<div class="head">
        <div><p class="eyebrow">${icon('people')}${scope}</p><h1>Refund requests</h1></div>
        ${canCreate ? html`<a class="btn" href="/refunds/new">${icon('plus')}New request</a>` : ''}
      </div>
      <div class="stats">
        <div class="stat"><div class="k"><span class="dot pending"></span>Awaiting approval</div><div class="v">${count('pending')}</div></div>
        <div class="stat"><div class="k"><span class="dot approved"></span>Approved</div><div class="v">${count('approved')}</div></div>
        <div class="stat"><div class="k"><span class="dot rejected"></span>Rejected</div><div class="v">${count('rejected')}</div></div>
        <div class="stat"><div class="k"><span class="dot all"></span>Approved value</div><div class="v">${formatCents(approvedTotal)}</div></div>
      </div>
      <div class="card">
        <div class="card-h"><h2>${shown.length} ${shown.length === 1 ? 'request' : 'requests'}</h2>
          <div class="seg">${seg('all', 'All')}${seg('pending', 'Pending')}${seg('approved', 'Approved')}${seg('rejected', 'Rejected')}</div></div>
        ${
          shown.length === 0
            ? html`<div class="empty">No refunds to show.</div>`
            : html`<table><thead><tr><th>Customer</th><th>SSN</th><th class="num">Amount</th><th>Status</th><th>Sign-offs</th><th>Requested</th><th></th></tr></thead><tbody>
          ${shown.map(
            (r) => html`<tr>
              <td><a class="rowlink cust" href="/refunds/${r.id}">${avatar(r.customerName, 'sm')}<span><b>${r.customerName}</b><span class="muted small">#${r.id} · ${r.team}</span></span></a></td>
              <td class="mono muted">${r.customerSsnMasked}</td>
              <td class="num">${formatCents(r.amountCents)}</td>
              <td>${statusPill(r.status)}</td>
              <td>${approvalChips(r)}</td>
              <td class="small"><span class="nowrap">${day(r.createdAt)}</span><div class="muted">${r.createdBy.split('@')[0]}</div></td>
              <td><a class="chev" href="/refunds/${r.id}" aria-label="Open refund #${r.id}">${icon('chevron')}</a></td>
            </tr>`,
          )}
          </tbody></table>`
        }
      </div>`,
  );
}

export function newRefundPage(
  ctx: PageCtx,
  customers: { id: string; name: string; email: string }[],
  team: string,
  error?: string,
  values: { customerId?: string; amount?: string; reason?: string } = {},
): string {
  const tier = (ic: keyof typeof ICONS, color: string, title: string, text: string) =>
    html`<div class="tier"><div class="ic ${color}">${icon(ic)}</div><div><b>${title}</b><span>${text}</span></div></div>`;
  return layout(
    'New request',
    { ...ctx, active: 'new' },
    html`<div class="head"><div><p class="eyebrow"><a href="/refunds">Requests</a> ${icon('chevron')} New</p><h1>New refund request</h1><p class="sub">For a ${team} customer.</p></div></div>
    <div class="grid">
      <form class="card" method="post" action="/refunds"><div class="card-b pt">
        <input type="hidden" name="_csrf" value="${ctx.csrf}">
        ${error ? html`<div class="notice err field">${icon('alert')}<span>${error}</span></div>` : ''}
        <div class="field"><label for="amount">Amount</label><div class="amount"><span>$</span><input id="amount" name="amount" inputmode="decimal" placeholder="0.00" value="${values.amount ?? ''}" required></div></div>
        <div class="field"><label for="customerId">Customer</label>
          <span class="select"><select id="customerId" name="customerId" required>
            <option value="">Choose a customer</option>
            ${customers.map((c) => html`<option value="${c.id}" ${values.customerId === c.id ? new Html('selected') : ''}>${c.name} (${c.email})</option>`)}
          </select></span></div>
        <div class="field"><label for="reason">Reason</label><textarea id="reason" name="reason" required maxlength="500" placeholder="Why is this refund needed?">${values.reason ?? ''}</textarea></div>
        <div class="row"><button class="btn wide" type="submit">Submit request</button><a class="btn secondary" href="/refunds">Cancel</a></div>
      </div></form>
      <div class="card"><div class="card-h pb"><h2>Who needs to sign off</h2></div>
        <div class="tiers">
          ${tier('checkCircle', 'green', '$500 or less', 'Approved instantly')}
          ${tier('person', 'orange', 'Over $500', 'A manager approves')}
          ${tier('shield', 'purple', 'Over $5,000', 'A manager and compliance approve')}
        </div>
        <div class="card-b pt0"><div class="notice info">${icon('info')}<span>Nobody can approve their own request.</span></div></div>
      </div>
    </div>`,
  );
}

export function detailPage(ctx: PageCtx, d: RefundDetail, flash?: { kind: 'ok' | 'warn' | 'err'; text: string }, revealedSsn?: string): string {
  const r = d.refund;
  const waiting = new Set(pendingApprovals(r));
  const li = (label: string, value: unknown) => html`<div class="li"><span class="lbl">${label}</span><span class="val">${value}</span></div>`;
  const flashIcon = flash?.kind === 'ok' ? icon('checkCircle') : icon(flash?.kind === 'err' ? 'alert' : 'info');
  return layout(
    `Refund #${r.id}`,
    { ...ctx, active: 'refunds' },
    html`<div class="head"><div><p class="eyebrow"><a href="/refunds">Requests</a> ${icon('chevron')} #${r.id}</p>
      <div class="row title-row"><h1>${formatCents(r.amountCents)}</h1>${statusPill(r.status)}</div>
      <p class="sub">Refund to ${r.customerName}</p></div></div>
    ${flash ? html`<div class="notice ${flash.kind} flash">${flashIcon}<span>${flash.text}</span></div>` : ''}
    <div class="grid">
      <div>
        <div class="card"><div class="card-h"><h2>Details</h2></div><div class="list">
          ${li('Customer', html`<span class="cust end">${avatar(r.customerName, 'sm')}${r.customerName}</span>`)}
          ${li('Email', r.customerEmail)}
          ${li('SSN', revealedSsn ? html`<span class="revealed">${revealedSsn}</span>` : html`<span class="mono">${r.customerSsnMasked}</span>`)}
          ${li('Reason', r.reason)}
          ${li('Team', r.team)}
          ${li('Requested by', r.createdBy)}
          ${li('Requested', when(r.createdAt))}
        </div></div>
        ${
          d.canRevealSsn && !revealedSsn
            ? html`<form class="card" method="post" action="/refunds/${r.id}/reveal-ssn">
            <div class="card-h"><h2>Reveal SSN</h2><span class="pill role plain">${icon('eye')}Compliance only</span></div>
            <div class="card-b"><input type="hidden" name="_csrf" value="${ctx.csrf}">
            <div class="field"><label for="ssnReason">Reason for access</label><input id="ssnReason" name="reason" required minlength="5" placeholder="e.g. Identity verification for case 4821">
            <p class="hint">The reveal and your reason are recorded in the audit log.</p></div>
            <button class="btn secondary" type="submit">${icon('eye')}Reveal SSN</button></div>
          </form>`
            : ''
        }
      </div>
      <div>
        <div class="card"><div class="card-h"><h2>Sign-offs</h2></div>
          ${
            r.requiredApprovals.length === 0
              ? html`<ul class="tl"><li><span class="node done">${icon('check')}</span><div class="t"><b>Approved automatically</b><span class="muted">$500 or less needs no sign-off.</span></div></li></ul>`
              : html`<ul class="tl">${r.requiredApprovals.map((role) => {
                  const dec = r.decisions.find((x) => x.role === role);
                  const state = dec ? (dec.decision === 'approve' ? 'done' : 'no') : waiting.has(role) && r.status === 'pending' ? 'wait' : '';
                  const label = dec ? (dec.decision === 'approve' ? 'Approved' : 'Rejected') : r.status === 'pending' ? 'Waiting for sign-off' : 'Not needed';
                  return html`<li><span class="node ${state}">${dec ? icon(dec.decision === 'approve' ? 'check' : 'x') : icon('clock')}</span>
                    <div class="t"><b>${roleName(role)}</b><span class="muted">${label}${dec ? html` · ${dec.decidedBy} · ${when(dec.decidedAt)}` : ''}</span>
                    ${dec?.comment ? html`<blockquote>${dec.comment}</blockquote>` : ''}</div></li>`;
                })}</ul>`
          }
        </div>
        <div class="card"><div class="card-h"><h2>Decision</h2></div><div class="card-b">
          ${
            d.decide.allowed
              ? html`<form method="post" action="/refunds/${r.id}/decision">
              <input type="hidden" name="_csrf" value="${ctx.csrf}">
              <div class="notice info field">${icon('shield')}<span>You're signing off as <b>${roleName(d.decide.role)}</b>.</span></div>
              <div class="field"><label for="comment">Comment (optional)</label><textarea id="comment" name="comment" maxlength="500" placeholder="Add a note for the record"></textarea></div>
              <div class="row"><button class="btn wide" name="decision" value="approve" type="submit">${icon('check')}Approve</button><button class="btn danger wide" name="decision" value="reject" type="submit">${icon('x')}Reject</button></div>
            </form>`
              : html`<div class="notice ${d.decide.code === 'already_decided' ? '' : 'warn'}">${icon(d.decide.code === 'already_decided' ? 'lock' : 'info')}<span>${d.decide.reason}</span></div>`
          }
        </div></div>
      </div>
    </div>`,
  );
}

export function auditPage(ctx: PageCtx, entries: AuditEntry[]): string {
  const denied = entries.filter((e) => e.result === 'denied').length;
  return layout(
    'Audit log',
    { ...ctx, active: 'audit' },
    html`<div class="head"><div><p class="eyebrow">${icon('lock')}Read-only · append-only</p><h1>Audit log</h1><p class="sub">Every action and refusal, newest first.</p></div></div>
    <div class="stats three">
      <div class="stat"><div class="k"><span class="dot all"></span>Events</div><div class="v">${entries.length}</div></div>
      <div class="stat"><div class="k"><span class="dot success"></span>Allowed</div><div class="v">${entries.length - denied}</div></div>
      <div class="stat"><div class="k"><span class="dot denied"></span>Refused</div><div class="v">${denied}</div></div>
    </div>
    <div class="card"><table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Result</th><th>Reason</th></tr></thead><tbody>
    ${entries.map(
      (e) => html`<tr><td class="small muted nowrap">${when(e.at)}</td>
        <td><span class="cust">${avatar(e.actorEmail || '?', 'sm')}<span><b class="small">${e.actorEmail || 'unknown'}</b><span class="muted small">${e.actorRole ? roleName(e.actorRole) : 'No role'}</span></span></span></td>
        <td><span class="code">${e.action}</span></td><td class="small">${e.target}</td><td>${statusPill(e.result)}</td><td class="small muted">${e.reason}</td></tr>`,
    )}
    </tbody></table></div>`,
  );
}
