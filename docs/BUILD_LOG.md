# Build log

Started 16:54 PST on 2026-11-28 (spec received). Times below are wall-clock and approximate.

## Order and time

| # | Part | Time |
|---|---|---|
| 1 | Scaffold: Node 22 via nvm, TypeScript/Express 5/Vitest, docker-compose Postgres 16, `config/dev.json` + `config/prod.json` | ~1 min |
| 2 | Platform layer: types, `DataSource` interface, policy (roles, row access, thresholds, `canDecide`), `Platform` with audit-in-transaction | ~2 min |
| 3 | Adapters: Postgres (schema + triggers for append-only audit, final decisions, no self-approval) and JSON file (copy-on-write transactions, atomic rename) | ~2 min |
| 4 | Okta: read-only lookup of `refunds-*` group members via API token, seed data from those members, OIDC code + PKCE with `client_secret_post` | ~1 min |
| 5 | UI: server-rendered, Apple-style pages (list, new, detail with decision + SSN reveal, audit, 403), CSP, CSRF, 30-min sessions | ~1 min |
| 6 | Real Okta checks: discovery 200, `/login` redirect with PKCE S256, made-up code → `invalid_grant` | ~1 min |
| 7 | Tests (platform × both adapters, Postgres triggers, HTTP, config, architecture) + GitHub Actions CI | ~2 min |
| 8 | Docs + PR | ~2 min |

## What broke and how it was fixed

- **No Node on the VM.** `npm` wasn't on PATH. Installed Node 22 with nvm (the spec targets Node 22).
- **Okta secrets not yet available when work began.** Built the platform and tests first, then wired Okta once the secrets were saved.
- **Agent account in Okta is `PASSWORD_EXPIRED`.** Noted for the demo; signing in as the agent will prompt a password change. Okta config wasn't touched.
- **CSRF refusal audit was fire-and-forget.** The HTTP test for "every refusal leaves an audit row" failed intermittently because the response returned before the audit write landed. The CSRF check now awaits the audit write before responding.
- **No-export test was too clever.** The first version matched TypeScript `export` keywords. It now extracts the route paths from `src/app.ts` and asserts none look like export/download/csv.

## What was cut

- Postgres row-level security as a second layer (see NEXT_STEPS).
- SSN encryption at rest; SSNs are fictional and stored in clear.
- Durable session store (express-session memory store; sessions reset on restart).
- Branch protection on `main` isn't configured from code; CI runs on every push and PR, but GitHub settings must require it.
- Real sign-in as each of the three Okta users wasn't done by the agent (needs their passwords/MFA); the Okta flow was verified up to the token exchange, and the post-login flow is covered by HTTP tests with a stubbed identity provider.
- Pagination, search, editing pending requests, and notifications.

## CI workflow placement

- **Push rejected for `.github/workflows/ci.yml`.** Devin's GitHub connection lacks the `workflow` scope, so it can't create workflow files. The workflow is committed at `ci/github-actions-ci.yml`; a repo owner needs to move it to `.github/workflows/ci.yml` (GitHub UI: Add file → paste) for CI to run on every push.

## UI redesign (after first review)

- Mika found the first UI plain. Rebuilt the views in an Apple style: frosted nav bar with segmented links, self-hosted Inter (served from `/static/inter.woff2`, so the CSP stays `'self'`-only), stat tiles and a status segmented filter on the list, Settings-style detail rows, a sign-off timeline, and a plain sign-in card (a marketing-style hero was tried and dropped: this is an internal tool). Inline `style=` attributes and `data:` URIs were avoided so the CSP didn't need loosening. ~5 min.
