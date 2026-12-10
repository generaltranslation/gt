import { callerSignal } from './transport';

export type UserTokenProvider = {
  getAccessToken: () => Promise<string>;
  refreshAccessToken: () => Promise<string | undefined>;
};

/** Attaches the user's bearer token and retries once with a refreshed token after a 401. */
export function createUserTokenFetch(
  fetchImplementation: typeof fetch,
  provider: UserTokenProvider
): typeof fetch {
  return async (input, init) => {
    const request = new Request(input, init);
    const signal = callerSignal(input, init) ?? request.signal;
    if (request.headers.has('Authorization'))
      return fetchImplementation(request, { signal });
    request.headers.set(
      'Authorization',
      `Bearer ${await provider.getAccessToken()}`
    );

    const response = await fetchImplementation(request.clone(), { signal });
    if (response.status !== 401) return response;

    const refreshedAccessToken = await provider.refreshAccessToken();
    if (!refreshedAccessToken) return response;
    await response.body?.cancel();
    request.headers.set('Authorization', `Bearer ${refreshedAccessToken}`);
    return fetchImplementation(request, { signal });
  };
}
