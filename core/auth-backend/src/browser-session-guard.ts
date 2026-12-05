/**
 * The browser-session branch of request authentication, extracted so the
 * revocation guard is pinned by tests.
 *
 * Better Auth serves `getSession` from a signed cookie cache for up to
 * `SESSION_COOKIE_CACHE_MAX_AGE_SECONDS` without touching the database, so a
 * session revoked on any pod would otherwise keep authenticating until the
 * cached cookie expires. Revocation writes a marker to the SHARED auth cache;
 * this guard rejects a session carrying one.
 */
export async function resolveLiveBrowserSession<
  TSession extends { session: { id: string }; user: unknown },
>({
  getSession,
  isSessionRevoked,
}: {
  getSession: () => Promise<TSession | null | undefined>;
  isSessionRevoked: (sessionId: string) => Promise<boolean>;
}): Promise<TSession | undefined> {
  const session = await getSession();
  if (!session?.user) return undefined;
  if (await isSessionRevoked(session.session.id)) return undefined;
  return session;
}
