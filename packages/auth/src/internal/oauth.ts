import open from 'open';
import * as oidc from 'openid-client';
import type { UserTokenProvider } from '@generaltranslation/api';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  defaultBaseUrl,
  defaultDashboardUrl,
} from 'generaltranslation/internal';
import {
  deleteOAuthTokens,
  readOAuthTokens,
  withCredentialsLock,
  writeOAuthTokens,
} from './credentialStore.js';
import type { OAuthTokens } from './credentialStore.js';
import { UserAuthError, loginRequiredError } from './errors.js';
import { startLoopbackServer } from './loopback.js';

/** Public native client seeded by the authorization server; never a secret. */
const OAUTH_CLIENT_ID = 'gt-cli';
/** Explicit on both grants: identity, refresh and the user's dashboard permissions.
 * Must match the seeded gt-cli client; the device endpoint does not default scope.
 */
const OAUTH_SCOPE = 'openid profile offline_access gt:*';
// Refresh before expiry so an in-flight request does not carry an expired token.
const TOKEN_REFRESH_BUFFER_MS = 30_000;

export type DeviceCode = {
  userCode: string;
  verificationUri: string;
  verificationUriComplete?: string;
};
export type UserInfo = { email?: string; name?: string; sub: string };
export type AuthOptions = {
  /** Authorization server; GT_AUTH_URL, then the General Translation dashboard, when omitted. */
  authBaseUrl?: string;
  fetch?: typeof fetch;
  /** Receives a complete `gt Warning:` diagnostic; `console.warn` when omitted. */
  onWarning?: (message: string) => void;
};
type ApiOptions = AuthOptions & {
  /** API the login is for; GT_API_URL, then the public General Translation API, when omitted. */
  baseUrl?: string;
};
export type LoginOptions = ApiOptions & {
  noBrowser?: boolean;
  onDeviceCode?: (deviceCode: DeviceCode) => void;
  signal?: AbortSignal;
  onAuthorizationUrl?: (url: string) => void;
  openBrowser?: (url: string) => Promise<unknown>;
  timeoutMs?: number;
  /** Added to the sign-in URLs as `utm_*` parameters, to attribute sign-ups to the tool that started them. */
  utm?: Partial<Record<(typeof UTM_KEYS)[number], string>>;
};

const UTM_KEYS = ['source', 'medium', 'campaign', 'content'] as const;

function withUtm(url: URL, utm: LoginOptions['utm']): URL {
  for (const key of UTM_KEYS) {
    const value = utm?.[key];
    if (value) url.searchParams.set(`utm_${key}`, value);
  }
  return url;
}

function oauthFailure(
  whatHappened: string,
  fix?: string,
  details?: string
): UserAuthError {
  return new UserAuthError('oauth', whatHappened, fix, details);
}

/**
 * An abort or a timeout, raw from a signal check or wrapped by the client
 * library, which rethrows a DOMException from its own operations as a
 * ClientError coded OAUTH_ABORT or OAUTH_TIMEOUT.
 */
function isCancellation(error: unknown): boolean {
  if (error instanceof oidc.ClientError)
    return error.code === 'OAUTH_ABORT' || error.code === 'OAUTH_TIMEOUT';
  return (
    error instanceof Error &&
    ['AbortError', 'TimeoutError'].includes(error.name)
  );
}

function cancelledFailure(): UserAuthError {
  return oauthFailure(
    'Sign in was cancelled or timed out',
    'Run `gt login` again'
  );
}

function oauthError(error: unknown, fallback: string): UserAuthError {
  if (isCancellation(error)) return cancelledFailure();
  if (
    error instanceof oidc.AuthorizationResponseError ||
    error instanceof oidc.ResponseBodyError
  ) {
    const descriptions: Record<string, string> = {
      access_denied: 'Sign in was denied in the browser',
      expired_token: 'The sign-in code expired before it was approved',
      invalid_scope: 'The authorization server rejected the requested scopes',
      invalid_grant: 'Your login or sign-in code expired or was already used',
      invalid_client: 'This authorization server does not recognize the gt CLI',
      unauthorized_client:
        'This authorization server does not recognize the gt CLI',
    };
    return oauthFailure(
      descriptions[error.error] ?? fallback,
      ['invalid_client', 'unauthorized_client'].includes(error.error)
        ? 'Check GT_AUTH_URL or update the server'
        : 'Run `gt login` again',
      // Scope descriptions are useful configuration diagnostics, not token data.
      error.error === 'invalid_scope' ? error.error_description : undefined
    );
  }
  if (error instanceof oidc.ClientError) {
    const status =
      error.cause instanceof Response ? ` (HTTP ${error.cause.status})` : '';
    return oauthFailure(
      `${fallback}${status}`,
      'Check the authorization server and try again',
      error.code
    );
  }
  // Do not expose transport causes, callback URLs or token responses.
  return oauthFailure(fallback, 'Check the authorization server and try again');
}

function assertEndpoint(url: URL, issuer: URL): void {
  if (
    url.username ||
    url.password ||
    url.hash ||
    (url.protocol !== 'https:' &&
      !(issuer.protocol === 'http:' && url.origin === issuer.origin))
  ) {
    throw oauthFailure(
      'The authorization server supplied an unsafe endpoint',
      'Use HTTPS, or same-origin local development HTTP'
    );
  }
}

async function configuration(
  {
    authBaseUrl = getAuthBaseUrl(),
    fetch: fetchImplementation = globalThis.fetch,
  }: AuthOptions,
  signal?: AbortSignal
): Promise<oidc.Configuration> {
  const issuer = new URL(authBaseUrl);
  const local =
    issuer.hostname === 'localhost' ||
    issuer.hostname.endsWith('.localhost') ||
    issuer.hostname === '127.0.0.1' ||
    issuer.hostname === '[::1]';
  if (
    issuer.username ||
    issuer.password ||
    issuer.search ||
    issuer.hash ||
    (issuer.protocol !== 'https:' && !(issuer.protocol === 'http:' && local))
  ) {
    throw oauthFailure(
      'GT_AUTH_URL is not a trusted issuer URL',
      'Use HTTPS, or a local development HTTP issuer without credentials, query or fragment'
    );
  }
  return oidc.discovery(issuer, OAUTH_CLIENT_ID, undefined, oidc.None(), {
    execute:
      issuer.protocol === 'http:'
        ? [oidc.enableNonRepudiationChecks, oidc.allowInsecureRequests]
        : [oidc.enableNonRepudiationChecks],
    [oidc.customFetch]: (url, init) => {
      assertEndpoint(new URL(url), issuer);
      return fetchImplementation(url, {
        ...init,
        // Include operation cancellation in JWKS fetches as well as token requests.
        signal: signal
          ? AbortSignal.any([signal, ...(init.signal ? [init.signal] : [])])
          : init.signal,
        body:
          init.body instanceof Uint8Array
            ? new Uint8Array(init.body)
            : init.body,
      });
    },
  });
}

function parseTokens(
  result: oidc.TokenEndpointResponse & oidc.TokenEndpointResponseHelpers,
  previous?: OAuthTokens
): Omit<OAuthTokens, 'resource'> {
  const subject = result.claims()?.sub ?? previous?.subject;
  if (!subject || (previous && subject !== previous.subject)) {
    throw oauthFailure(
      'The authorization server did not confirm the expected account identity',
      'Run `gt login` again'
    );
  }
  if (
    result.token_type !== 'bearer' ||
    typeof result.expires_in !== 'number' ||
    !Number.isFinite(result.expires_in) ||
    result.expires_in <= 0
  ) {
    throw oauthFailure(
      'The authorization server returned an unsupported token type or lifetime'
    );
  }
  return {
    accessToken: result.access_token,
    expiresAt: Date.now() + result.expires_in * 1000,
    refreshToken: result.refresh_token ?? previous?.refreshToken ?? '',
    scope: result.scope ?? previous?.scope ?? OAUTH_SCOPE,
    tokenType: result.token_type,
    subject,
  };
}

function getAuthBaseUrl(): string {
  return (process.env.GT_AUTH_URL ?? `${defaultDashboardUrl}/api/auth`).replace(
    /\/$/,
    ''
  );
}

/** Resource indicators are the API origin serialized as a URL href (trailing slash). */
function toApiResource(baseUrl?: string): string {
  return new URL(baseUrl ?? (process.env.GT_API_URL || defaultBaseUrl)).href;
}

async function loginWithDeviceCode(options: LoginOptions): Promise<void> {
  if (options.noBrowser && !options.onDeviceCode) {
    throw oauthFailure(
      'Device login needs a way to display the verification code',
      'Provide onDeviceCode when using noBrowser'
    );
  }
  const authBaseUrl = options.authBaseUrl ?? getAuthBaseUrl();
  const resource = toApiResource(options.baseUrl);
  const lifetime = new AbortController();
  const signal = options.signal
    ? AbortSignal.any([options.signal, lifetime.signal])
    : lifetime.signal;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let result: oidc.TokenEndpointResponse & oidc.TokenEndpointResponseHelpers;
  try {
    signal.throwIfAborted();
    const config = await configuration({ ...options, authBaseUrl }, signal);
    const started = Date.now();
    const response = await oidc.initiateDeviceAuthorization(config, {
      scope: OAUTH_SCOPE,
      resource,
    });
    const deadline = started + response.expires_in * 1000;
    const checkLifetime = () => {
      if (Date.now() >= deadline)
        lifetime.abort(new DOMException('Device code expired', 'TimeoutError'));
      signal.throwIfAborted();
    };
    checkLifetime();
    timer = setTimeout(
      () =>
        lifetime.abort(new DOMException('Device code expired', 'TimeoutError')),
      deadline - Date.now()
    );
    assertEndpoint(new URL(response.verification_uri), new URL(authBaseUrl));
    if (response.verification_uri_complete)
      assertEndpoint(
        new URL(response.verification_uri_complete),
        new URL(authBaseUrl)
      );
    const verificationUri = withUtm(
      new URL(response.verification_uri),
      options.utm
    ).href;
    const verificationUriComplete =
      response.verification_uri_complete &&
      withUtm(new URL(response.verification_uri_complete), options.utm).href;
    options.onDeviceCode?.({
      userCode: response.user_code,
      verificationUri,
      verificationUriComplete,
    });
    checkLifetime();
    if (!options.noBrowser) {
      void (options.openBrowser ?? open)(
        verificationUriComplete ?? verificationUri
      ).catch(() => undefined);
    }
    result = await oidc.pollDeviceAuthorizationGrant(
      config,
      response,
      { resource },
      { signal }
    );
    checkLifetime();
  } catch (error) {
    throw oauthError(error, 'Could not complete device sign in');
  } finally {
    clearTimeout(timer);
  }
  await writeOAuthTokens(
    { ...parseTokens(result), resource },
    authBaseUrl,
    options.onWarning
  );
}

/** How long the callback page waits to learn the account's name. */
export const ACCOUNT_LOOKUP_TIMEOUT_MS = 3000;

/**
 * The email, else the profile name, from the userinfo endpoint, within the
 * lookup budget; undefined when the endpoint fails, stalls, or returns
 * claims that are not strings. Never throws. When the budget expires the
 * request itself is aborted through `cancel`, which the configuration's
 * fetch honors, so a stalled endpoint holds no socket open after the page
 * has been served and the command can exit.
 */
async function lookupAccountName(
  config: oidc.Configuration,
  accessToken: string,
  subject: string,
  cancel: AbortController
): Promise<string | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const budget = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      cancel.abort();
      resolve(undefined);
    }, ACCOUNT_LOOKUP_TIMEOUT_MS);
  });
  const lookup = oidc
    .fetchUserInfo(config, accessToken, subject)
    .then((user) =>
      typeof user.email === 'string'
        ? user.email
        : typeof user.name === 'string'
          ? user.name
          : undefined
    )
    .catch(() => undefined);
  try {
    return await Promise.race([lookup, budget]);
  } finally {
    clearTimeout(timer);
  }
}

/** Browser S256/loopback, or device login for SSH, --no-browser and bind failure. */
export async function login(options: LoginOptions = {}): Promise<void> {
  if (
    options.noBrowser ||
    process.env.SSH_CONNECTION ||
    process.env.SSH_CLIENT ||
    process.env.SSH_TTY
  ) {
    return loginWithDeviceCode({ ...options, noBrowser: true });
  }
  const authBaseUrl = options.authBaseUrl ?? getAuthBaseUrl();
  const resource = toApiResource(options.baseUrl);
  // Fired only by the account lookup's budget, after the exchange; nothing
  // else is in flight on this configuration then.
  const cancelLookup = new AbortController();
  // The caller's signal stops the configuration's requests too, so an
  // aborted login ends the exchange instead of finishing and storing it.
  const signal = options.signal
    ? AbortSignal.any([options.signal, cancelLookup.signal])
    : cancelLookup.signal;
  const config = await configuration({ ...options, authBaseUrl }, signal).catch(
    (error: unknown) => {
      throw oauthError(error, 'Could not discover the authorization server');
    }
  );
  const loopback = await startLoopbackServer().catch(() => undefined);
  if (!loopback) return loginWithDeviceCode(options);
  try {
    const codeVerifier = oidc.randomPKCECodeVerifier();
    const state = oidc.randomState();
    const authorizationUrl = oidc.buildAuthorizationUrl(config, {
      redirect_uri: loopback.redirectUri,
      scope: OAUTH_SCOPE,
      resource,
      state,
      code_challenge: await oidc.calculatePKCECodeChallenge(codeVerifier),
      code_challenge_method: 'S256',
    });
    withUtm(authorizationUrl, options.utm);
    assertEndpoint(authorizationUrl, new URL(authBaseUrl));
    // The errors the page shows as a denial: the exchange read a validated
    // access_denied response, so the page and the terminal agree.
    const denials = new WeakSet<object>();
    // Set once the login is being stored. From then on the stored login is
    // the outcome, and an abort no longer reports a cancellation.
    let storing = false;
    const callback = loopback.waitForCallback(
      async (callbackUrl) => {
        const result = await oidc
          .authorizationCodeGrant(
            config,
            callbackUrl,
            {
              pkceCodeVerifier: codeVerifier,
              expectedState: state,
              idTokenExpected: true,
            },
            { resource }
          )
          .catch((error: unknown) => {
            const failure = oauthError(
              error,
              'Failed to authenticate via web browser'
            );
            if (
              error instanceof oidc.AuthorizationResponseError &&
              error.error === 'access_denied'
            )
              denials.add(failure);
            throw failure;
          });
        const tokens = { ...parseTokens(result), resource };
        // The browser page names the account: the email when the userinfo
        // carries one, else the profile name. The lookup is best effort: a
        // failure, a malformed claim or a slow endpoint only leaves the name
        // off the page.
        const account = await lookupAccountName(
          config,
          tokens.accessToken,
          tokens.subject,
          cancelLookup
        );
        // The lookup swallows the caller's abort with its other errors. A
        // login cancelled by now stores nothing, so the login it would have
        // replaced stays as it was.
        if (options.signal?.aborted) throw cancelledFailure();
        storing = true;
        await writeOAuthTokens(tokens, authBaseUrl, options.onWarning);
        return { account };
      },
      options.timeoutMs,
      {
        describe: (outcome) => ({ account: outcome.account }),
        failure: (error) =>
          error instanceof Error && denials.has(error) ? 'denied' : 'failed',
      }
    );
    // Printing/launching may fail before we await the listener.
    callback.catch(() => undefined);
    options.onAuthorizationUrl?.(authorizationUrl.href);
    void (options.openBrowser ?? open)(authorizationUrl.href).catch(
      () => undefined
    );
    // No request is in flight while the user is in the browser, so the
    // caller's abort has to end the wait itself.
    const aborted = new Promise<never>((_, reject) => {
      const cancel = () => {
        if (!storing) reject(cancelledFailure());
      };
      if (options.signal?.aborted) cancel();
      else options.signal?.addEventListener('abort', cancel, { once: true });
    });
    await Promise.race([callback, aborted]);
  } finally {
    loopback.close();
  }
}

const pendingRefreshes = new Map<string, Promise<OAuthTokens>>();
/** `staleAccessToken` is the access token the caller found unusable. */
function refreshTokens(
  options: AuthOptions,
  staleAccessToken: string
): Promise<OAuthTokens> {
  const authBaseUrl = options.authBaseUrl ?? getAuthBaseUrl();
  const pending = pendingRefreshes.get(authBaseUrl);
  if (pending) return pending;
  const refresh = exchangeRefreshToken(
    { ...options, authBaseUrl },
    staleAccessToken
  ).finally(() => pendingRefreshes.delete(authBaseUrl));
  pendingRefreshes.set(authBaseUrl, refresh);
  return refresh;
}

/**
 * One process at a time. The server replaces the refresh token on each use,
 * and signs the account out of every session when a replaced one is sent
 * again, which a second process holding the same stored login would do.
 */
function exchangeRefreshToken(
  options: AuthOptions & { authBaseUrl: string },
  staleAccessToken: string
): Promise<OAuthTokens> {
  return withCredentialsLock(async () => {
    const current = await readOAuthTokens(
      options.authBaseUrl,
      options.onWarning
    );
    if (!current?.refreshToken) throw loginRequiredError();
    // Another process refreshed this login while this one waited.
    if (
      current.accessToken !== staleAccessToken &&
      current.expiresAt > Date.now() + TOKEN_REFRESH_BUFFER_MS
    )
      return current;
    const result = await (async () =>
      oidc.refreshTokenGrant(
        await configuration(options),
        current.refreshToken
      ))().catch((error: unknown) => {
      throw oauthError(error, 'Could not refresh your login');
    });
    // The grant reuses the bound resource, so the refreshed token keeps its audience.
    const tokens = {
      ...parseTokens(result, current),
      resource: current.resource,
    };
    await writeOAuthTokens(tokens, options.authBaseUrl, options.onWarning);
    return tokens;
  });
}

async function validTokens(
  options: AuthOptions
): Promise<OAuthTokens | undefined> {
  const tokens = await readOAuthTokens(
    options.authBaseUrl ?? getAuthBaseUrl(),
    options.onWarning
  );
  if (!tokens || tokens.expiresAt > Date.now() + TOKEN_REFRESH_BUFFER_MS)
    return tokens;
  return refreshTokens(options, tokens.accessToken);
}

/**
 * Whether a usable stored login exists for this API; does not refresh or
 * contact the server. An obsolete stored login is not one.
 */
export async function hasLogin(options: ApiOptions = {}): Promise<boolean> {
  const tokens = await readOAuthTokens(
    options.authBaseUrl ?? getAuthBaseUrl(),
    options.onWarning
  ).catch((error: unknown) => {
    if (error instanceof UserAuthError && error.code === 'obsolete_credentials')
      return undefined;
    throw error;
  });
  return tokens?.resource === toApiResource(options.baseUrl);
}

/** Construction is deliberately free of auth/storage/discovery I/O. */
export function createUserTokenProvider(
  options: ApiOptions = {}
): UserTokenProvider {
  // Check the audience before any refresh so a stale mismatched login is
  // never rotated on behalf of the wrong API.
  const storedTokens = async (): Promise<OAuthTokens> => {
    const tokens = await readOAuthTokens(
      options.authBaseUrl ?? getAuthBaseUrl(),
      options.onWarning
    );
    if (!tokens) throw loginRequiredError();
    const resource = toApiResource(options.baseUrl);
    if (tokens.resource !== resource) {
      throw new UserAuthError(
        'resource_mismatch',
        `You are signed in to ${tokens.resource}, but this project uses ${resource}`,
        'Run `gt login` in this project to sign in to its API'
      );
    }
    return tokens;
  };
  return {
    getAccessToken: async () => {
      const tokens = await storedTokens();
      if (tokens.expiresAt > Date.now() + TOKEN_REFRESH_BUFFER_MS)
        return tokens.accessToken;
      return (await refreshTokens(options, tokens.accessToken)).accessToken;
    },
    refreshAccessToken: async () => {
      const tokens = await storedTokens();
      return (await refreshTokens(options, tokens.accessToken)).accessToken;
    },
  };
}

export async function logout(options: AuthOptions = {}): Promise<void> {
  const authBaseUrl = options.authBaseUrl ?? getAuthBaseUrl();
  try {
    const tokens = await readOAuthTokens(authBaseUrl, options.onWarning);
    if (tokens?.refreshToken)
      await oidc.tokenRevocation(
        await configuration(options),
        tokens.refreshToken,
        { token_type_hint: 'refresh_token' }
      );
  } catch {
    (options.onWarning ?? console.warn)(
      createDiagnosticMessage({
        source: 'gt',
        severity: 'Warning',
        whatHappened:
          'Signed out locally, but remote session revocation could not be confirmed',
        fix: 'Revoke the session in the dashboard if needed',
      })
    );
  } finally {
    await deleteOAuthTokens(authBaseUrl, options.onWarning);
  }
}

export async function whoAmI(options: AuthOptions = {}): Promise<UserInfo> {
  const tokens = await validTokens(options);
  if (!tokens) throw loginRequiredError();
  try {
    const result = await oidc.fetchUserInfo(
      await configuration(options),
      tokens.accessToken,
      tokens.subject
    );
    return { sub: result.sub, email: result.email, name: result.name };
  } catch (error) {
    throw oauthError(error, 'Could not validate your account identity');
  }
}
