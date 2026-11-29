# Mika Demo: Refunds

A small internal refunds tool. It's a proof of concept for one question: can a coding agent rebuild the control layer a fintech gets from Power Apps (identity, data permissions, approvals, audit, safe change) quickly and safely?

Every control lives in one platform layer (`src/platform/`). Routes call `Platform`, `Platform` applies the rules, and only adapters touch storage:

```
browser ─▶ Express routes (src/app.ts) ─▶ Platform (src/platform/index.ts) ─▶ DataSource ─▶ Postgres | JSON file
             no storage access              identity → roles, row access,       adapters only store/load
                                            SSN masking, approval rules,        + DB triggers as 2nd line
                                            audit in the same transaction
```

## Run it

Requires Node 22 and Docker.

```sh
cp .env.example .env        # fill in the values below
npm ci
npm run db:up               # Postgres 16 on :5432 via docker compose
npm run okta:members        # optional: lists refunds-* group members (needs OKTA_API_TOKEN)
npm run seed                # 12 fictional refunds in payments-ops, created by AGENT_EMAIL
npm run dev                 # http://localhost:3000
```

Tests (both adapters; needs Postgres running): `npm test`. Typecheck: `npm run typecheck`.

To use the JSON adapter instead: `DATA_SOURCE=json npm run seed && DATA_SOURCE=json npm run dev` (data in `data/refunds.json`).

## Environment variables

| Variable | Purpose |
|---|---|
| `APP_ENV` | `dev` or `prod`. Selects `config/dev.json` or `config/prod.json`. |
| `DATA_SOURCE` | `postgres` (default) or `json`. Prod only allows `postgres`. |
| `DATABASE_URL` | Postgres connection string. |
| `JSON_DATA_FILE` | JSON adapter file (default `data/refunds.json`). |
| `APP_BASE_URL` | Default `http://localhost:3000`. Must be https in prod. |
| `SESSION_SECRET` | Cookie signing secret. Required (32+ chars) in prod. |
| `OKTA_ISSUER` | Okta org authorization server, e.g. `https://<org>.okta.com` (no `/oauth2/default`). |
| `OKTA_CLIENT_ID`, `OKTA_CLIENT_SECRET` | OIDC web app credentials. Sent as `client_secret_post`. |
| `OKTA_API_TOKEN` | Optional, read-only. Used only by `npm run okta:members`. |
| `AGENT_EMAIL`, `MANAGER_EMAIL` | Seed users; both are put on team `payments-ops`. |
| `TEST_DATABASE_URL` | Postgres for tests (each test run uses a throwaway schema). |

Okta app settings this expects: sign-in redirect `http://localhost:3000/auth/callback`, sign-out redirect `http://localhost:3000`, and a groups claim filter of "starts with `refunds-`". Groups map to roles: `refunds-agent` → agent, `refunds-manager` → manager, `refunds-compliance` → compliance.

## Rules at a glance

| Rule | Where it's enforced |
|---|---|
| Deny by default: no `refunds-` group → 403, audited | `Platform.signIn`, `requireActor` |
| Agents/managers see only their team; compliance sees all | `policy.canViewRefund` |
| SSN masked (`***-**-1234`) for everyone; compliance can reveal with a reason | `toView`, `Platform.revealSsn` |
| Refunds are submitted by customers; employees can't create them | no create route (tested in `tests/http.test.ts`) |
| Approve/reject limits: agent ≤ $500, compliance ≤ $5,000, manager any amount | `policy.DECISION_LIMIT_CENTS` / `canDecide` (+ DB trigger) |
| One decision per refund; no self-approval; decided refunds are final | `policy.canDecide` (+ DB triggers) |
| Every action and refusal is audited, in the same transaction as the change | `Platform` + `DataSource.transaction` |
| Audit is append-only | no update/delete code paths + Postgres trigger on UPDATE/DELETE/TRUNCATE |
| Prod refuses JSON, seed data, http, weak session secret | `unsafeSettings`, `startPlatform` |
| No export endpoint | tested in `tests/architecture.test.ts` |

## 5-minute demo script

Okta users (from the `refunds-*` groups): agent `marcus.lee@example.com`, manager `alison.scott@example.com`, compliance `sam.smith@example.com`. Use a private window per user, or sign out between steps.

The seed loads 12 pending customer requests (from $49.99 to $12,000) into `payments-ops`.

1. **Agent (Marcus).** Sign in as the agent. You see only `payments-ops` refunds, SSNs masked, and no way to create a refund. **Approve** a refund of $500 or less. Open one over $500: no buttons, and the card says you can decide up to $500.
2. **Compliance (Sam).** Sign in as compliance. You see every team's refunds. **Reject** the $4,750 refund; open the $5,200 one and you get no buttons (compliance decides up to $5,000). Enter a reason under **Reveal SSN** to see the full SSN.
3. **Manager (Alison).** Sign in as the manager. **Approve** the $12,000 refund and **Reject** another with a comment. Managers can decide any amount. Then open **Audit log** (every refunds role can see it): every sign-in, view, decision, reveal and refusal is listed.
4. **No-group user.** Sign in as an Okta user who isn't in any `refunds-` group: you get the **No access** page, and a `sign_in / denied` row appears in the audit log. If there's no such user, run `npx vitest run -t "no refunds- group"` to show the passing test.

## Docs

- [docs/BUILD_LOG.md](docs/BUILD_LOG.md): build order, timing, what broke, what was cut.
- [docs/NEXT_STEPS.md](docs/NEXT_STEPS.md): hardening to do next.
