# Refunds Platform

A governed refund-approval application for payments teams, built as a code-first alternative to a Microsoft Power Apps solution.

Employees sign in with Okta, see only the refund requests they are entitled to see, approve or reject them within the limits of their role, and leave a complete audit trail behind. Every one of those controls is enforced in a single platform layer, backed by database constraints, and covered by automated tests.

![Refund requests list](docs/images/refund-list.png)

## Contents

- [What it does](#what-it-does)
- [How it compares to Power Apps](#how-it-compares-to-power-apps)
- [Architecture](#architecture)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Guided walkthrough](#guided-walkthrough)
- [Testing](#testing)
- [Deployment](#deployment)
- [Project structure](#project-structure)
- [Further documentation](#further-documentation)

## What it does

| Capability | Behaviour |
|---|---|
| **Single sign-on** | Okta OpenID Connect (Authorization Code with PKCE). Okta groups map to application roles. |
| **Deny by default** | A user outside the `refunds-` groups gets a "No access" page, and the attempt is audited. |
| **Team-scoped data** | Agents and managers see only their own team's refunds. Compliance sees every team. |
| **Sensitive-data masking** | Social Security numbers are masked (`***-**-1234`) for every role. There is no reveal or export path. |
| **Approval limits** | Agents decide refunds up to $500, compliance up to $5,000, managers any amount. |
| **Decision integrity** | One decision per refund. Decided refunds are final. Nobody can decide a request they submitted. |
| **Audit log** | Every sign-in, view, decision and refusal is recorded, in the same transaction as the change it describes. The log is append-only. |
| **Safe configuration** | Production refuses to start with a file-based store, demo data, a non-HTTPS URL or a weak session secret. |

| Refund detail and decision | Refusals are explained and audited |
|---|---|
| ![Refund detail](docs/images/refund-detail.png) | ![Access denied](docs/images/access-denied.png) |

## How it compares to Power Apps

A Power Apps solution gets its governance from the surrounding Power Platform. This project provides the same control surface in a small TypeScript codebase that you own, review and test like any other software.

| Control | Power Platform | Refunds Platform |
|---|---|---|
| Identity | Microsoft Entra ID sign-in | Okta OIDC with PKCE; groups map to roles in [`policy.ts`](src/platform/policy.ts) |
| Row-level access | Dataverse security roles and business units | Team scope applied to every read in the platform layer |
| Column-level protection | Dataverse column security | SSNs masked before data leaves the platform layer |
| Approvals | Power Automate approval flows | Role limits and decision rules in code, repeated as Postgres triggers |
| Auditing | Dataverse auditing | Append-only audit log written in the same transaction as each action |
| Data-loss prevention | DLP policies on connectors | No export endpoint, enforced by a test; strict Content Security Policy |
| Environments | Dev/test/prod environments and solutions | `config/dev.json` and `config/prod.json`, with startup checks that reject unsafe production settings |
| Change management | Solution import/export | Git history, pull requests and an automated test suite |
| Data storage | Dataverse | PostgreSQL, behind a storage interface so the backing store can be swapped |

What this approach adds:

- **Rules are readable.** The whole access and approval policy is about 100 lines in one file.
- **Rules are tested.** 90 automated tests cover the policy, both storage adapters, the database triggers and the HTTP layer.
- **Rules have two lines of defence.** The platform layer enforces them; the database rejects any write that would break them.
- **You choose the stack.** Standard Node.js, Express and PostgreSQL, deployable anywhere, with your existing identity provider.

## Architecture

```
Browser ──▶ Express routes ──▶ Platform ──▶ DataSource ──▶ PostgreSQL
            src/app.ts         src/platform  (interface)    or JSON file
            no storage access  identity, access,            store and load only,
                               masking, approvals, audit    plus integrity guards
```

Routes never touch storage. They call `Platform`, which resolves the user's roles and teams, applies the policy, masks sensitive fields and writes the audit entry. Storage adapters only store and load. An architecture test fails the build if code outside `src/platform/` imports a storage module.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full design.

## Getting started

Requirements: Node.js 22 or later, Docker, and an Okta OIDC web application.

```sh
cp .env.example .env    # then fill in the values described below
npm ci
npm run db:up           # PostgreSQL 16 on localhost:5432
npm run seed            # 12 sample refund requests for team payments-ops
npm run dev             # http://localhost:3000
```

### Okta setup

Create an OIDC **Web Application** in Okta with:

| Setting | Value |
|---|---|
| Sign-in redirect URI | `http://localhost:3000/auth/callback` |
| Sign-out redirect URI | `http://localhost:3000` |
| Groups claim | Filter: starts with `refunds-` |

Then create these groups and assign users to them:

| Okta group | Role | Can decide |
|---|---|---|
| `refunds-agent` | Agent | Up to $500, own team |
| `refunds-compliance` | Compliance | Up to $5,000, all teams |
| `refunds-manager` | Manager | Any amount, own team |

`npm run okta:members` lists the current members of each group (requires `OKTA_API_TOKEN`).

## Configuration

| Variable | Purpose |
|---|---|
| `APP_ENV` | `dev` or `prod`. Selects `config/dev.json` or `config/prod.json`. |
| `DATA_SOURCE` | `postgres` (default) or `json`. Production allows only `postgres`. |
| `DATABASE_URL` | PostgreSQL connection string. |
| `JSON_DATA_FILE` | File used by the JSON adapter. Default `data/refunds.json`. |
| `APP_BASE_URL` | Public URL of the app. Default `http://localhost:3000`. Must be HTTPS in production. |
| `PORT` | Listening port. Default `3000`. |
| `SESSION_SECRET` | Cookie signing secret. Required in production, at least 32 characters. |
| `OKTA_ISSUER` | Okta org authorization server, e.g. `https://<org>.okta.com` (without `/oauth2/default`). |
| `OKTA_CLIENT_ID`, `OKTA_CLIENT_SECRET` | OIDC web application credentials. |
| `OKTA_API_TOKEN` | Optional, read-only. Used only by `npm run okta:members`. |
| `AGENT_EMAIL`, `MANAGER_EMAIL` | Users that `npm run seed` places on team `payments-ops`. |
| `TEST_DATABASE_URL` | PostgreSQL used by the tests. Defaults to `DATABASE_URL`. |

To run without PostgreSQL in development, use the JSON adapter:

```sh
DATA_SOURCE=json npm run seed && DATA_SOURCE=json npm run dev
```

## Guided walkthrough

The sample data is 12 pending requests from $49.99 to $12,000, all on team `payments-ops`. Use one Okta user per role, in a private window each.

1. **Agent.** Sign in as a member of `refunds-agent`. You see only `payments-ops` refunds, with SSNs masked. Approve a refund of $500 or less. Open one above $500: there are no decision buttons, and the page explains who can decide it.
2. **Compliance.** Sign in as a member of `refunds-compliance`. You see every team. Reject the $4,750 refund. Open the $5,200 refund: it is above the compliance limit, so it cannot be decided.
3. **Manager.** Sign in as a member of `refunds-manager`. Approve the $12,000 refund and reject another with a comment. Open **Audit log** to see every sign-in, view, decision and refusal so far.
4. **No access.** Sign in as an Okta user in no `refunds-` group. You get the "No access" page, and a denied `sign_in` entry appears in the audit log.

## Testing

```sh
npm run db:up
npm run typecheck
npm test
```

The suite runs the platform tests against both the PostgreSQL and JSON adapters, exercises the database triggers directly, drives the HTTP layer end to end, and checks the architecture rules. Each run uses a throwaway PostgreSQL schema.

## Deployment

```sh
npm ci
npm run build
APP_ENV=prod npm start
```

With `APP_ENV=prod` the server refuses to start unless all of the following hold:

- `DATA_SOURCE` is `postgres`
- `APP_BASE_URL` is an HTTPS URL
- `SESSION_SECRET` is at least 32 characters
- Okta issuer and client credentials are set
- the database contains no sample data

Operational characteristics:

- **Sessions** last 30 minutes, use secure, HTTP-only cookies, and are held in the server process. Run a single instance, or supply a shared `express-session` store to run several. Users sign in again after a restart.
- **Schema** is created on first start; no separate migration step is needed.
- **TLS** is expected to terminate at a reverse proxy in front of the app.
- **Health check** is available at `GET /healthz`.

## Project structure

```
config/                 Environment profiles (dev, prod)
docs/                   Architecture and security documentation
scripts/                Operational scripts (Okta group lookup)
src/
  app.ts                HTTP routes, sessions, CSRF, security headers
  server.ts             Entry point and startup checks
  config.ts             Configuration loading and validation
  auth/                 Okta OIDC client
  platform/             Control layer: policy, types, audit, storage interface
    adapters/           PostgreSQL and JSON storage adapters, database schema
  web/                  Server-rendered views and styles
tests/                  Policy, platform, PostgreSQL, HTTP, config and architecture tests
```

## Further documentation

- [Architecture](docs/ARCHITECTURE.md): layers, request flow, data model and how to extend the platform.
- [Security and controls](docs/SECURITY.md): every control, where it is enforced and how it is tested.
