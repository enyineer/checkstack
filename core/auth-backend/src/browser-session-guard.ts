/**
 * The browser-session branch of request authentication, extracted so the
 * revocation guard is pinned by tests.
 *
 * Better Auth serves `getSession` from a signed cookie cache for up to
 * `SESSION_COOKIE_CACHE_MAX_AGE_SECONDS` without touching the database, so a
 * session revoked on any pod would otherwise keep authenticating until the
 * cached cookie expires. Revocation writes a marker to the SHARED auth cache;
 * this guard rejects a session carrying one.
 *
 * The session is read without extending it. Better Auth extends the row and the
 * cookie together, and only its own `/api/auth/get-session` response, which
 * every page load and tab focus asks for, carries the new cookie. Extended here,
 * by an API call or the check of an open signal socket, the row would outlive
 * every cookie, and the browser would never be told to renew its own.
 */
export async function resolveLiveBrowserSession<
  TSession extends { session: { id: string }; user: unknown },
>({
  getSession,
  isSessionRevoked,
}: {
  getSession: (options: {
    query: { disableRefresh: true };
  }) => Promise<TSession | null | undefined>;
  isSessionRevoked: (sessionId: string) => Promise<boolean>;
}): Promise<TSession | undefined> {
  const session = await getSession({ query: { disableRefresh: true } });
  if (!session?.user) return undefined;
  if (await isSessionRevoked(session.session.id)) return undefined;
  return session;
}
