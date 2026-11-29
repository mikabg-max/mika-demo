import { formatCents, pendingApprovals, type Actor, type AuditEntry, type RefundDetail, type RefundView } from '../platform/index.js';
import { Html, html } from './html.js';

export interface PageCtx {
  actor?: Actor;
  csrf?: string;
  active?: 'refunds' | 'new' | 'audit';
}

const dateFmt = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });
const when = (iso: string) => dateFmt.format(new Date(iso));
const roleName = (r: string) => (r === 'manager' ? 'Manager' : r === 'compliance' ? 'Compliance' : r === 'agent' ? 'Agent' : r);

export function layout(title: string, ctx: PageCtx, body: Html): string {
  const a = ctx.actor;
  const nav = a
    ? html`<nav class="nav"><div class="nav-in">
        <a class="brand" href="/refunds">Refunds</a>
        <div class="nav-links">
          <a href="/refunds" class="${ctx.active === 'refunds' ? 'on' : ''}">All requests</a>
          ${a.roles.includes('agent') || a.roles.includes('manager') ? html`<a href="/refunds/new" class="${ctx.active === 'new' ? 'on' : ''}">New request</a>` : ''}
          ${a.roles.includes('compliance') ? html`<a href="/audit" class="${ctx.active === 'audit' ? 'on' : ''}">Audit log</a>` : ''}
        </div>
        <div class="who">
          <span>${a.email}</span>
          ${a.roles.map((r) => html`<span class="pill role">${roleName(r)}</span>`)}
          <form method="post" action="/logout"><input type="hidden" name="_csrf" value="${ctx.csrf}"><button class="btn link" type="submit">Sign out</button></form>
        </div>
      </div></nav>`
    : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${html`${title}`} · Refunds</title><link rel="stylesheet" href="/static/app.css"></head><body>${nav}<main>${body}</main></body></html>`;
}

export function landingPage(): string {
  return layout(
    'Sign in',
    {},
    html`<section class="hero"><div>
      <h1>Refunds.</h1>
      <p class="sub">Request, approve and audit customer refunds.</p>
      <a class="btn lg" href="/login">Sign in with Okta</a>
    </div></section>`,
  );
}

export function forbiddenPage(email: string, reason: string): string {
  return layout(
    'No access',
    {},
    html`<section class="hero"><div>
      <h1>No access.</h1>
      <p class="sub">${reason}</p>
      <p class="muted small">Signed in as ${email}. Ask an Okta admin to add you to a refunds- group.</p>
      <a class="btn secondary mt" href="/logout">Sign out of Okta</a>
    </div></section>`,
  );
}

export function messagePage(ctx: PageCtx, title: string, message: string, kind: 'err' | 'warn' = 'err'): string {
  return layout(
    title,
    ctx,
    html`<div class="head"><div><h1>${title}</h1></div></div>
      <div class="card"><div class="notice ${kind}">${message}</div><p class="mt"><a href="/refunds">Back to refunds</a></p></div>`,
  );
}

function approvalSummary(r: RefundView): Html {
  if (r.requiredApprovals.length === 0) return html`<span class="muted small">Auto-approved</span>`;
  const waiting = new Set(pendingApprovals(r));
  const rejected = r.decisions.find((d) => d.decision === 'reject');
  return html`<span class="small">${r.requiredApprovals.map(
    (role, i) =>
      html`${i ? ' · ' : ''}${roleName(role)} ${rejected?.role === role ? '✕' : waiting.has(role) ? html`<span class="muted">pending</span>` : '✓'}`,
  )}</span>`;
}

export function listPage(ctx: PageCtx, refunds: RefundView[], scope: string, canCreate: boolean): string {
  return layout(
    'Refunds',
    { ...ctx, active: 'refunds' },
    html`<div class="head">
        <div><h1>Refunds</h1><p class="sub">${scope}</p></div>
        ${canCreate ? html`<a class="btn" href="/refunds/new">New request</a>` : ''}
      </div>
      <div class="card">
        ${
          refunds.length === 0
            ? html`<p class="muted">No refunds you can see yet.</p>`
            : html`<table><thead><tr><th>ID</th><th>Customer</th><th>SSN</th><th class="num">Amount</th><th>Status</th><th>Approvals</th><th>Team</th><th>Created</th></tr></thead><tbody>
          ${refunds.map(
            (r) => html`<tr class="link">
              <td><a href="/refunds/${r.id}">#${r.id}</a></td>
              <td>${r.customerName}<div class="muted small">${r.customerEmail}</div></td>
              <td class="mono">${r.customerSsnMasked}</td>
              <td class="num">${formatCents(r.amountCents)}</td>
              <td><span class="pill ${r.status}">${r.status}</span></td>
              <td>${approvalSummary(r)}</td>
              <td class="small">${r.team}</td>
              <td class="small muted">${when(r.createdAt)}<div>${r.createdBy}</div></td>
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
  return layout(
    'New request',
    { ...ctx, active: 'new' },
    html`<div class="head"><div><h1>New request</h1><p class="sub">Refund for a ${team} customer.</p></div></div>
    <div class="grid">
      <form class="card" method="post" action="/refunds">
        <input type="hidden" name="_csrf" value="${ctx.csrf}">
        ${error ? html`<div class="notice err field">${error}</div>` : ''}
        <div class="field"><label for="customerId">Customer</label>
          <select id="customerId" name="customerId" required>
            <option value="">Choose a customer</option>
            ${customers.map((c) => html`<option value="${c.id}" ${values.customerId === c.id ? new Html('selected') : ''}>${c.name} (${c.email})</option>`)}
          </select></div>
        <div class="field"><label for="amount">Amount (USD)</label><input id="amount" name="amount" inputmode="decimal" placeholder="0.00" value="${values.amount ?? ''}" required></div>
        <div class="field"><label for="reason">Reason</label><textarea id="reason" name="reason" required maxlength="500" placeholder="Why is this refund needed?">${values.reason ?? ''}</textarea></div>
        <button class="btn" type="submit">Submit request</button>
      </form>
      <div class="card"><h2>Approval rules</h2>
        <ul class="steps">
          <li><span>$500 or less</span><span class="pill approved">Approved instantly</span></li>
          <li><span>Over $500</span><span class="pill pending">Manager</span></li>
          <li><span>Over $5,000</span><span class="pill pending">Manager + Compliance</span></li>
        </ul>
        <p class="muted small mt">Nobody can approve their own request.</p>
      </div>
    </div>`,
  );
}

export function detailPage(ctx: PageCtx, d: RefundDetail, flash?: { kind: 'ok' | 'warn' | 'err'; text: string }, revealedSsn?: string): string {
  const r = d.refund;
  const waiting = new Set(pendingApprovals(r));
  return layout(
    `Refund #${r.id}`,
    { ...ctx, active: 'refunds' },
    html`<div class="head"><div><p class="muted small"><a href="/refunds">Refunds</a> › #${r.id}</p><h1>${formatCents(r.amountCents)}</h1>
      <p class="sub">Refund #${r.id} for ${r.customerName} <span class="pill ${r.status}">${r.status}</span></p></div></div>
    ${flash ? html`<div class="notice ${flash.kind} field">${flash.text}</div>` : ''}
    <div class="grid">
      <div>
        <div class="card"><h2>Details</h2><dl>
          <dt>Customer</dt><dd>${r.customerName}</dd>
          <dt>Email</dt><dd>${r.customerEmail}</dd>
          <dt>SSN</dt><dd>${revealedSsn ? html`<span class="revealed">${revealedSsn}</span> <span class="muted small">reveal logged</span>` : html`<span class="mono">${r.customerSsnMasked}</span>`}</dd>
          <dt>Reason</dt><dd>${r.reason}</dd>
          <dt>Team</dt><dd>${r.team}</dd>
          <dt>Requested by</dt><dd>${r.createdBy}</dd>
          <dt>Requested</dt><dd>${when(r.createdAt)}</dd>
        </dl></div>
        ${
          d.canRevealSsn && !revealedSsn
            ? html`<form class="card" method="post" action="/refunds/${r.id}/reveal-ssn">
            <h2>Reveal SSN</h2><input type="hidden" name="_csrf" value="${ctx.csrf}">
            <div class="field"><label for="ssnReason">Reason for access</label><input id="ssnReason" name="reason" required minlength="5" placeholder="e.g. Identity verification for case 4821"></div>
            <button class="btn secondary" type="submit">Reveal</button> <span class="muted small">The reveal and your reason are recorded in the audit log.</span>
          </form>`
            : ''
        }
      </div>
      <div>
        <div class="card"><h2>Approvals</h2>
          ${
            r.requiredApprovals.length === 0
              ? html`<p class="muted">$500 or less, so it was approved when it was created.</p>`
              : html`<ul class="steps">${r.requiredApprovals.map((role) => {
                  const dec = r.decisions.find((x) => x.role === role);
                  return html`<li><span>${roleName(role)}${dec ? html`<div class="muted small">${dec.decidedBy} · ${when(dec.decidedAt)}${dec.comment ? html` · “${dec.comment}”` : ''}</div>` : ''}</span>
                    <span class="pill ${dec ? (dec.decision === 'approve' ? 'approved' : 'rejected') : waiting.has(role) && r.status === 'pending' ? 'pending' : 'role'}">${dec ? (dec.decision === 'approve' ? 'Approved' : 'Rejected') : r.status === 'pending' ? 'Waiting' : 'Not needed'}</span></li>`;
                })}</ul>`
          }
        </div>
        <div class="card"><h2>Decision</h2>
          ${
            d.decide.allowed
              ? html`<form method="post" action="/refunds/${r.id}/decision">
              <input type="hidden" name="_csrf" value="${ctx.csrf}">
              <p class="muted small">You're signing off as <strong>${roleName(d.decide.role)}</strong>.</p>
              <div class="field"><label for="comment">Comment (optional)</label><textarea id="comment" name="comment" maxlength="500"></textarea></div>
              <div class="row"><button class="btn" name="decision" value="approve" type="submit">Approve</button><button class="btn danger" name="decision" value="reject" type="submit">Reject</button></div>
            </form>`
              : html`<div class="notice ${d.decide.code === 'already_decided' ? '' : 'warn'}">${d.decide.reason}</div>`
          }
        </div>
      </div>
    </div>`,
  );
}

export function auditPage(ctx: PageCtx, entries: AuditEntry[]): string {
  return layout(
    'Audit log',
    { ...ctx, active: 'audit' },
    html`<div class="head"><div><h1>Audit log</h1><p class="sub">Every action and refusal, newest first. Read-only and append-only.</p></div></div>
    <div class="card"><table><thead><tr><th>When</th><th>Who</th><th>Role</th><th>Action</th><th>Target</th><th>Result</th><th>Reason</th></tr></thead><tbody>
    ${entries.map(
      (e) => html`<tr><td class="small muted">${when(e.at)}</td><td class="small">${e.actorEmail}</td><td class="small">${e.actorRole}</td>
        <td class="mono">${e.action}</td><td class="small">${e.target}</td><td><span class="pill ${e.result}">${e.result}</span></td><td class="small">${e.reason}</td></tr>`,
    )}
    </tbody></table></div>`,
  );
}
