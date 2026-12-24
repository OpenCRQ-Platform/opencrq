const XTM_SIGN_IN_PATH = '/api/auth/xtm/login';

/** The backend route that sends the browser to XTM One, carrying where to land afterwards. */
export const xtmSignInHref = (redirect?: string): string => (
  redirect ? `${XTM_SIGN_IN_PATH}?${new URLSearchParams({ redirect }).toString()}` : XTM_SIGN_IN_PATH
);

export type SignInPage = 'redirect' | 'sign-in' | 'unavailable' | 'refused';

/**
 * What a browser with no session sees: XTM One at once, else why the last attempt did not go
 * through. After a sign-out, until XTM One's session has ended too, the button: going there on its own
 * would sign the person straight back in.
 */
export const signInPage = (
  { available, error, signedOut }: { available: boolean, error?: string, signedOut?: boolean },
): SignInPage => {
  if (error === 'unavailable') {
    return 'unavailable';
  }
  if (error) {
    return 'refused';
  }
  if (!available) {
    return 'unavailable';
  }
  return signedOut ? 'sign-in' : 'redirect';
};

/** How long before its end a session is renewed on a navigation. */
export const SESSION_RENEWAL_WINDOW_MS = 10 * 60_000;

/**
 * Whether a navigation renews the session through XTM One now: a session XTM One renews, ending
 * within the renewal window. Renewing on a navigation, before the end, never loses a form being
 * edited, which a redirect once the session has ended would.
 */
export const renewsSessionNow = (
  { sessionExpiresAt, renewsThroughXtmOne }: { sessionExpiresAt: string | null, renewsThroughXtmOne: boolean },
  now: number,
): boolean => renewsThroughXtmOne
  && sessionExpiresAt !== null
  && new Date(sessionExpiresAt).getTime() - now < SESSION_RENEWAL_WINDOW_MS;
