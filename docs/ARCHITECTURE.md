# Architecture

Refunds Platform is a server-rendered Node.js application. Its defining design choice is that every governance control lives in one layer, `src/platform/`, so that controls cannot be bypassed by a route and do not depend on which database is in use.

## Layers

```
Browser ──▶ Express routes ──▶ Platform ──▶ DataSource ──▶ PostgreSQL | JSON file
```

| Layer | Location | Responsibility |
|---|---|---|
| Web | `src/app.ts`, `src/web/` | Routing, sessions, CSRF, security headers, HTML rendering. No storage access. |
| Identity | `src/auth/oidc.ts` | Okta OpenID Connect: Authorization Code flow with PKCE, state and nonce checks, sign-out. |
| Platform | `src/platform/index.ts`, `policy.ts` | Roles, team scope, SSN masking, approval rules and audit. Anything not explicitly allowed is denied. |
| Storage | `src/platform/datasource.ts`, `adapters/` | Storing and loading records, transactions, and integrity guards. |

Two rules keep the layers honest, and both are enforced by `tests/architecture.test.ts`:

- Code outside `src/platform/` may not import a storage adapter, the database driver or the file system (configuration loading excepted).
- The application exposes no export or download route.

## Request flow

A decision on a refund shows the whole path:

1. The route checks the session and the CSRF token, then calls `Platform.decide(actor, id, decision, comment)`.
2. `Platform` opens a transaction and loads the refund with a row lock.
3. `policy.canDecide` checks team access, that the refund is still pending, that the actor did not submit it, and that the amount is within the actor's limit.
4. If allowed, the decision, the new status and the audit entry are written in that same transaction.
5. If refused, the refusal is written to the audit log and a typed `PlatformDenied` error is returned to the route, which renders the reason.

The same `canDecide` result drives the user interface, so a button is shown only when the action would succeed.

## Policy

`src/platform/policy.ts` is the single source of truth for:

- the Okta group to role mapping
- which teams' refunds a role may see
- the decision limit for each role and the maximum refund amount
- the wording that describes those rules in the interface

The PostgreSQL schema and the JSON adapter derive their limits and allowed values from these same constants, so a policy change is made in one place.

## Data model

| Table | Contents |
|---|---|
| `customers` | Customer name, email and SSN |
| `team_memberships` | Which team each employee belongs to |
| `refunds` | Refund requests: team, customer, amount, category, reason, status |
| `decisions` | One approve or reject decision per refund, with the deciding role and comment |
| `audit_log` | Append-only record of every action and refusal |

## Storage adapters

Both adapters implement the `DataSource` interface and pass the same test suite.

| Adapter | Use | Notes |
|---|---|---|
| PostgreSQL | Development and production | Transactions with row locks. Triggers reject changes to decided refunds, self-approval, decisions above a role's limit, and any update, delete or truncate of the audit log. Connections that fail during rollback are discarded rather than reused. |
| JSON file | Local development and tests | Copy-on-write transactions with atomic file replacement. Applies the same integrity guards in code. Not permitted in production. |

## Extending the platform

- **Change a limit or role.** Edit the constants in `policy.ts`. The interface text, both adapters and the database triggers follow.
- **Add a storage backend.** Implement `DataSource`, register it in `adapters/factory.ts`, and run the shared platform tests against it.
- **Add an action.** Add a method to `Platform` that checks policy and writes its audit entry in the same transaction, then add a route that calls it.
