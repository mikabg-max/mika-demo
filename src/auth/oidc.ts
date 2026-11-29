import * as client from 'openid-client';

export interface OidcChecks {
  state: string;
  nonce: string;
  codeVerifier: string;
}

export interface IdentityProvider {
  begin(): Promise<{ url: string; checks: OidcChecks }>;
  complete(callbackUrl: URL, checks: OidcChecks): Promise<{ claims: Record<string, unknown>; idToken: string }>;
  logoutUrl(idToken?: string): Promise<string>;
}

export const OIDC_SCOPES = 'openid profile email groups';

/**
 * Okta org authorization server, Authorization Code + PKCE.
 * client_secret_post on purpose: with client_secret_basic, openid-client form-encodes
 * the secret and Okta rejects secrets containing '-' or '_' (401 invalid_client).
 */
export function createOktaIdentityProvider(cfg: { issuer: string; clientId: string; clientSecret: string; baseUrl: string }): IdentityProvider {
  const redirectUri = `${cfg.baseUrl}/auth/callback`;
  let configPromise: Promise<client.Configuration> | null = null;
  const getConfig = () =>
    (configPromise ??= client
      .discovery(new URL(cfg.issuer), cfg.clientId, { redirect_uris: [redirectUri], response_types: ['code'] }, client.ClientSecretPost(cfg.clientSecret))
      .catch((err) => {
        configPromise = null;
        throw err;
      }));

  return {
    async begin() {
      const config = await getConfig();
      const codeVerifier = client.randomPKCECodeVerifier();
      const checks: OidcChecks = { state: client.randomState(), nonce: client.randomNonce(), codeVerifier };
      const url = client.buildAuthorizationUrl(config, {
        redirect_uri: redirectUri,
        scope: OIDC_SCOPES,
        code_challenge: await client.calculatePKCECodeChallenge(codeVerifier),
        code_challenge_method: 'S256',
        state: checks.state,
        nonce: checks.nonce,
      });
      return { url: url.href, checks };
    },

    async complete(callbackUrl, checks) {
      const config = await getConfig();
      const tokens = await client.authorizationCodeGrant(config, callbackUrl, {
        pkceCodeVerifier: checks.codeVerifier,
        expectedState: checks.state,
        expectedNonce: checks.nonce,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (!claims || !tokens.id_token) throw new Error('Okta returned no ID token');
      return { claims: { ...claims }, idToken: tokens.id_token };
    },

    async logoutUrl(idToken) {
      const config = await getConfig();
      if (!config.serverMetadata().end_session_endpoint) return cfg.baseUrl;
      return client.buildEndSessionUrl(config, { post_logout_redirect_uri: cfg.baseUrl, ...(idToken ? { id_token_hint: idToken } : {}) }).href;
    },
  };
}

/** Pulls the OAuth error code (e.g. invalid_grant) out of an openid-client error without exposing secrets. */
export function oauthErrorCode(err: unknown): string {
  const e = err as { error?: unknown; code?: unknown; cause?: { error?: unknown } };
  if (typeof e?.error === 'string') return e.error;
  if (typeof e?.cause?.error === 'string') return e.cause.error;
  if (typeof e?.code === 'string') return e.code;
  return 'unknown_error';
}
