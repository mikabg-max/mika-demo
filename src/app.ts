import { randomBytes, timingSafeEqual } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import session from 'express-session';
import { oauthErrorCode, type IdentityProvider, type OidcChecks } from './auth/oidc.js';
import { Platform, PlatformDenied, type Actor } from './platform/index.js';
import { CSS, INTER_FONT_PATH } from './web/styles.js';
import * as views from './web/views.js';

declare module 'express-session' {
  interface SessionData {
    actor?: Actor;
    loginAt?: number;
    csrf?: string;
    oidc?: OidcChecks;
    idToken?: string;
  }
}

export interface AppDeps {
  platform: Platform;
  idp: IdentityProvider;
  config: { baseUrl: string; sessionSecret: string; sessionMinutes: number; cookieSecure: boolean };
  logger?: Pick<Console, 'info' | 'warn' | 'error'>;
}

export function createApp({ platform, idp, config, logger = console }: AppDeps): express.Express {
  const app = express();
  const sessionMs = config.sessionMinutes * 60_000;
  app.disable('x-powered-by');
  if (config.cookieSecure) app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'none'; frame-ancestors 'none'; form-action 'self' https:",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
    });
    next();
  });
  app.use(express.urlencoded({ extended: false, limit: '20kb' }));
  app.use(
    session({
      name: 'refunds.sid',
      secret: config.sessionSecret,
      resave: false,
      saveUninitialized: false,
      rolling: false,
      cookie: { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, maxAge: sessionMs },
    }),
  );

  app.get('/static/app.css', (_req, res) => {
    res.set('Cache-Control', 'public, max-age=300').type('text/css').send(CSS);
  });
  app.get('/static/inter.woff2', (_req, res) => {
    res.sendFile(INTER_FONT_PATH, { headers: { 'Cache-Control': 'public, max-age=86400', 'Content-Type': 'font/woff2' } });
  });
  app.get('/healthz', (_req, res) => {
    res.json({ ok: true });
  });

  const csrfToken = (req: Request) => (req.session.csrf ??= randomBytes(24).toString('hex'));
  const ctx = (req: Request): views.PageCtx => ({ actor: req.session.actor, csrf: csrfToken(req) });

  const verifyCsrf = async (req: Request, res: Response, next: NextFunction) => {
    const sent = Buffer.from(String(req.body?._csrf ?? ''));
    const expected = Buffer.from(req.session.csrf ?? '');
    if (expected.length === 0 || sent.length !== expected.length || !timingSafeEqual(sent, expected)) {
      await platform.recordAccessDenied(req.session.actor ?? null, `${req.method} ${req.path}`, 'Missing or invalid CSRF token');
      res.status(403).send(views.messagePage(ctx(req), 'Request blocked', 'This form expired. Go back, refresh and try again.'));
      return;
    }
    next();
  };

  const requireActor = (req: Request, res: Response, next: NextFunction) => {
    const { actor, loginAt } = req.session;
    if (!actor || !loginAt || Date.now() - loginAt > sessionMs || actor.roles.length === 0) {
      req.session.destroy(() => res.redirect('/login'));
      return;
    }
    next();
  };
  const actorOf = (req: Request) => req.session.actor!;

  app.get('/', (req, res) => {
    if (req.session.actor) return res.redirect('/refunds');
    res.send(views.landingPage());
  });

  app.get('/login', async (req, res) => {
    const { url, checks } = await idp.begin();
    req.session.oidc = checks;
    req.session.save(() => res.redirect(url));
  });

  app.get('/auth/callback', async (req, res) => {
    const checks = req.session.oidc;
    if (!checks) {
      res.status(400).send(views.messagePage({}, 'Sign-in expired', 'Your sign-in attempt expired. Please start again from the home page.'));
      return;
    }
    let claims: Record<string, unknown>;
    let idToken: string;
    try {
      ({ claims, idToken } = await idp.complete(new URL(req.originalUrl, config.baseUrl), checks));
    } catch (err) {
      const code = oauthErrorCode(err);
      logger.warn(`[auth] callback failed: ${code}`);
      delete req.session.oidc;
      res.status(401).send(views.messagePage({}, 'Sign-in failed', `Okta did not complete the sign-in (${code}). Please try again.`));
      return;
    }
    const result = await platform.signIn(claims);
    req.session.regenerate((regenErr) => {
      if (regenErr) {
        res.status(500).send(views.messagePage({}, 'Error', 'Could not start a session.'));
        return;
      }
      req.session.idToken = idToken;
      if (!result.ok) {
        req.session.save(() => res.status(403).send(views.forbiddenPage(result.email, result.reason)));
        return;
      }
      req.session.actor = result.actor;
      req.session.loginAt = Date.now();
      req.session.save(() => res.redirect('/refunds'));
    });
  });

  const logout = async (req: Request, res: Response) => {
    const { actor, idToken } = req.session;
    if (actor) await platform.recordSignOut(actor);
    const url = await idp.logoutUrl(idToken).catch(() => config.baseUrl);
    req.session.destroy(() => {
      res.clearCookie('refunds.sid');
      res.redirect(url);
    });
  };
  app.post('/logout', verifyCsrf, logout);
  // GET is only offered to signed-in users with no access (no CSRF token available on that page).
  app.get('/logout', (req, res, next) => (req.session.actor ? res.redirect('/refunds') : logout(req, res).catch(next)));

  app.get('/refunds', requireActor, async (req, res) => {
    const actor = actorOf(req);
    const [refunds, teams, create] = [await platform.listRefunds(actor), await platform.teamsFor(actor), await platform.createCheck(actor)];
    const scope = actor.roles.includes('compliance') ? 'All teams' : teams.length ? `Team ${teams.join(', ')}` : 'You are not on a team';
    const status = String(req.query.status ?? 'all');
    const filter: views.StatusFilter = status === 'pending' || status === 'approved' || status === 'rejected' ? status : 'all';
    res.send(views.listPage(ctx(req), refunds, scope, create.allowed, filter));
  });

  app.get('/refunds/new', requireActor, async (req, res) => {
    const actor = actorOf(req);
    const check = await platform.createCheck(actor);
    if (!check.allowed) {
      await platform.recordAccessDenied(actor, 'GET /refunds/new', check.reason);
      res.status(403).send(views.messagePage(ctx(req), "Can't create refunds", check.reason));
      return;
    }
    res.send(views.newRefundPage(ctx(req), await platform.listCustomersForCreate(actor), check.team));
  });

  app.post('/refunds', requireActor, verifyCsrf, async (req, res) => {
    const actor = actorOf(req);
    const input = { amount: req.body.amount, customerId: req.body.customerId, reason: req.body.reason };
    try {
      const r = await platform.createRefund(actor, input);
      res.redirect(`/refunds/${r.id}?created=1`);
    } catch (err) {
      if (err instanceof PlatformDenied && err.code === 'invalid_input') {
        const check = await platform.createCheck(actor);
        res.status(400).send(views.newRefundPage(ctx(req), await platform.listCustomersForCreate(actor), check.allowed ? check.team : '', err.message, input));
        return;
      }
      throw err;
    }
  });

  const flashFor = (q: Request['query'], status: string): { kind: 'ok' | 'warn' | 'err'; text: string } | undefined => {
    if (q.created) return status === 'approved' ? { kind: 'ok', text: 'Request created and approved automatically ($500 or less).' } : { kind: 'warn', text: 'Request created. It now needs sign-off before it is approved.' };
    if (q.decided === 'approve') return { kind: 'ok', text: status === 'approved' ? 'Approved. The refund is now fully approved.' : 'Your approval is recorded. It still needs another sign-off.' };
    if (q.decided === 'reject') return { kind: 'err', text: 'Rejected. This refund is closed.' };
    return undefined;
  };

  app.get('/refunds/:id', requireActor, async (req, res) => {
    const detail = await platform.getRefund(actorOf(req), String(req.params.id));
    res.send(views.detailPage(ctx(req), detail, flashFor(req.query, detail.refund.status)));
  });

  app.post('/refunds/:id/decision', requireActor, verifyCsrf, async (req, res) => {
    const id = String(req.params.id);
    const decision = req.body.decision === 'reject' ? 'reject' : req.body.decision === 'approve' ? 'approve' : String(req.body.decision);
    await platform.decide(actorOf(req), id, decision as 'approve' | 'reject', String(req.body.comment ?? ''));
    res.redirect(`/refunds/${id}?decided=${decision}`);
  });

  app.post('/refunds/:id/reveal-ssn', requireActor, verifyCsrf, async (req, res) => {
    const actor = actorOf(req);
    const id = String(req.params.id);
    try {
      const ssn = await platform.revealSsn(actor, id, req.body.reason);
      const detail = await platform.getRefund(actor, id);
      res.send(views.detailPage(ctx(req), detail, { kind: 'warn', text: 'SSN revealed for this page view only. The reveal and your reason are in the audit log.' }, ssn));
    } catch (err) {
      if (err instanceof PlatformDenied && err.code === 'invalid_input') {
        const detail = await platform.getRefund(actor, id);
        res.status(400).send(views.detailPage(ctx(req), detail, { kind: 'err', text: err.message }));
        return;
      }
      throw err;
    }
  });

  app.get('/audit', requireActor, async (req, res) => {
    res.send(views.auditPage(ctx(req), await platform.listAudit(actorOf(req))));
  });

  app.use((req, res) => {
    res.status(404).send(views.messagePage(ctx(req), 'Not found', 'That page does not exist.', 'warn'));
  });

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof PlatformDenied) {
      res.status(err.httpStatus).send(views.messagePage(ctx(req), err.httpStatus === 404 ? 'Not found' : 'Not allowed', err.message, err.httpStatus === 409 ? 'warn' : 'err'));
      return;
    }
    logger.error('[app] unhandled error', err instanceof Error ? err.message : err);
    res.status(500).send(views.messagePage(ctx(req), 'Something went wrong', 'The request failed. Nothing was changed.'));
  });

  return app;
}
