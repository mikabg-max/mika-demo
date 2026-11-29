# Security and controls

This document lists each control in Refunds Platform, where it is enforced and which tests cover it.

## Identity and sessions

| Control | Enforcement |
|---|---|
| Single sign-on | Okta OpenID Connect, Authorization Code flow with PKCE (S256), state and nonce validation (`src/auth/oidc.ts`) |
| Role assignment | Okta groups `refunds-agent`, `refunds-compliance`, `refunds-manager` map to roles (`policy.rolesFromGroups`) |
| Deny by default | Users with no `refunds-` group are refused at sign-in and the attempt is audited (`Platform.signIn`) |
| Session lifetime | 30 minutes, fixed from sign-in, not extended by activity |
| Session cookie | HTTP-only, `SameSite=Lax`, `Secure` in production |
| Session fixation | The session is regenerated after sign-in |
| Sign-out | Ends the local session and the Okta session |

## Data access

| Control | Enforcement |
|---|---|
| Team scope | Agents and managers read only their own team's refunds; compliance reads all (`policy.canViewRefund`) |
| SSN masking | SSNs are masked before any record leaves the platform layer (`toView`); no role can view a full SSN |
| No export | There is no export or download endpoint; a test fails if one is added |
| No employee-created refunds | Refund requests originate from customers; the application has no create route |

## Approvals

| Control | Enforcement |
|---|---|
| Role limits | Agent up to $500, compliance up to $5,000, manager any amount (`policy.DECISION_LIMIT_CENTS`), repeated in a database trigger |
| No self-approval | A user cannot decide a request they submitted (`policy.canDecide`), repeated in a database trigger |
| Final decisions | One decision per refund; decided refunds and recorded decisions cannot be changed or deleted (database triggers) |
| Concurrent decisions | The refund row is locked for the duration of the decision transaction |

## Audit

| Control | Enforcement |
|---|---|
| Complete | Sign-ins, sign-outs, list and detail views, decisions and every refusal are recorded |
| Atomic | The audit entry is written in the same transaction as the change it describes |
| Append-only | No update or delete code path exists, and PostgreSQL triggers reject `UPDATE`, `DELETE` and `TRUNCATE` on the audit table |

## Web application

| Control | Enforcement |
|---|---|
| CSRF | Per-session token required on every state-changing request, compared in constant time; failures are audited |
| Content Security Policy | `default-src 'self'`, no scripts, no framing |
| Other headers | `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store` |
| Output encoding | All dynamic values are HTML-escaped by the view layer (`src/web/html.ts`) |
| Error handling | Session and identity-provider failures are logged and shown as a clear error page; secrets are never logged |

## Environment safety

Production (`APP_ENV=prod`) refuses to start when any of these is true:

- the data source is not PostgreSQL
- `APP_BASE_URL` is not HTTPS
- `SESSION_SECRET` is shorter than 32 characters
- Okta settings are missing or point at a custom authorization server path
- the database contains sample data, or seeding on start is requested

## Data handling

- Sample data is fictional: `@example.com` addresses and SSNs in the never-issued 900 to 999 range.
- SSNs are stored in the database as provided and masked on every read. Protect the database with your platform's disk or tablespace encryption and access controls.
- Secrets are read from environment variables and are never committed. `.env` is ignored by git.

## Test coverage

| Area | Tests |
|---|---|
| Policy rules and wording | `tests/policy.test.ts` |
| Platform behaviour on both adapters | `tests/platform.test.ts` |
| Database triggers and connection handling | `tests/postgres.test.ts` |
| Sign-in, sessions, CSRF, routes and refusals | `tests/http.test.ts` |
| Production startup checks | `tests/config.test.ts` |
| Layering and no-export rules | `tests/architecture.test.ts` |
