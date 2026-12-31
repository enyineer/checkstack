import { unknownName } from "@checkstack/common";
import { and, eq, gt, inArray, isNull, ne, or } from "drizzle-orm";
import type {
  AccountSession,
  OAuthClientSummary,
} from "@checkstack/auth-common";
import type { SafeDatabase, ScopedQueryRunner } from "@checkstack/backend-api";
import * as schema from "./schema";

/**
 * "Sessions & connected apps": every way an account is signed in, and real
 * revocation of each.
 *
 * Two kinds of sign-in exist:
 *
 * - Browser sessions: Better Auth `session` rows (any strategy).
 * - OAuth / MCP clients: a client the user authorized, represented by its
 *   `oauth_consent` row plus the access / refresh tokens it holds.
 *
 * Revocation deletes rows in the SHARED database inside one transaction, so it
 * takes effect on every pod at once: the OAuth bearer branch introspects every
 * call against `oauth_access_token`, and the refresh grant looks the refresh
 * token up in `oauth_refresh_token`. Better Auth's `/oauth2/delete-consent`
 * only removes the consent row and leaves issued tokens working, which is why
 * revoking a client here deletes its tokens too.
 *
 * Browser sessions are additionally served from Better Auth's signed cookie
 * cache for up to {@link SESSION_COOKIE_CACHE_MAX_AGE_SECONDS}; callers mark
 * the revoked session ids in the shared auth cache so a cookie-cached copy is
 * rejected too (see `browser-session-guard.ts`).
 */

/** Better Auth's `session.cookieCache.maxAge` (seconds), configured in index.ts. */
export const SESSION_COOKIE_CACHE_MAX_AGE_SECONDS = 5 * 60;

const OFFLINE_ACCESS_SCOPE = "offline_access";

type Runner = Pick<
  ScopedQueryRunner<typeof schema>,
  "select" | "selectDistinct" | "insert" | "update" | "delete"
>;

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

const BROWSERS: ReadonlyArray<[RegExp, string]> = [
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
  [/curl\//i, "curl"],
];

const PLATFORMS: ReadonlyArray<[RegExp, string]> = [
  [/iPhone|iPad|iPod/, "iOS"],
  [/Android/, "Android"],
  [/Mac OS X|Macintosh/, "macOS"],
  [/Windows/, "Windows"],
  [/CrOS/, "ChromeOS"],
  [/Linux/, "Linux"],
];

/** A short "Browser on Platform" label from a user-agent string. */
export function describeUserAgent({
  userAgent,
}: {
  userAgent: string | null;
}): string {
  if (!userAgent) return "Unknown device";
  const browser = BROWSERS.find(([re]) => re.test(userAgent))?.[1];
  const platform = PLATFORMS.find(([re]) => re.test(userAgent))?.[1];
  if (browser && platform) return `${browser} on ${platform}`;
  return browser ?? platform ?? "Unknown device";
}

interface SessionRow {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
}

interface TokenRow {
  clientId: string;
  createdAt: Date;
  expiresAt: Date;
  scopes: string[];
}

interface ConsentRow {
  clientId: string;
  scopes: string[];
  createdAt: Date;
  updatedAt: Date;
}

interface ClientRow {
  clientId: string;
  name: string | null;
}

const maxDate = (dates: Date[]): Date | undefined =>
  dates.length === 0
    ? undefined
    : new Date(Math.max(...dates.map((d) => d.getTime())));

const minDate = (dates: Date[]): Date | undefined =>
  dates.length === 0
    ? undefined
    : new Date(Math.min(...dates.map((d) => d.getTime())));

/**
 * Merge an account's browser sessions and OAuth client grants into one list:
 * the current session first, then most recently active first. Pure, so the
 * listing semantics are pinned by tests independent of the database.
 *
 * Every row passed in must already be LIVE (unexpired, unrevoked); a client
 * appears when it has a consent or at least one live token.
 */
export function buildAccountSessionList({
  sessions,
  consents,
  accessTokens,
  refreshTokens,
  clients,
  currentSessionId,
}: {
  sessions: SessionRow[];
  consents: ConsentRow[];
  accessTokens: TokenRow[];
  refreshTokens: TokenRow[];
  clients: ClientRow[];
  currentSessionId?: string;
}): AccountSession[] {
  const browser: AccountSession[] = sessions.map((s) => ({
    kind: "browser",
    id: s.id,
    label: describeUserAgent({ userAgent: s.userAgent }),
    userAgent: s.userAgent,
    ipAddress: s.ipAddress,
    createdAt: s.createdAt,
    lastActiveAt: s.updatedAt,
    expiresAt: s.expiresAt,
    scopes: [],
    offlineAccess: false,
    current: s.id === currentSessionId,
  }));

  const clientIds = new Set<string>([
    ...consents.map((c) => c.clientId),
    ...accessTokens.map((t) => t.clientId),
    ...refreshTokens.map((t) => t.clientId),
  ]);
  const nameOf = new Map(clients.map((c) => [c.clientId, c.name]));

  const oauth: AccountSession[] = [...clientIds].map((clientId) => {
    const consent = consents.filter((c) => c.clientId === clientId);
    const access = accessTokens.filter((t) => t.clientId === clientId);
    const refresh = refreshTokens.filter((t) => t.clientId === clientId);
    const scopes = new Set<string>([
      ...consent.flatMap((c) => c.scopes),
      ...access.flatMap((t) => t.scopes),
      ...refresh.flatMap((t) => t.scopes),
    ]);
    const issued = [...access, ...refresh].map((t) => t.createdAt);
    const createdAt =
      minDate([...consent.map((c) => c.createdAt), ...issued]) ?? new Date(0);
    const lastActiveAt =
      maxDate([...consent.map((c) => c.updatedAt), ...issued]) ?? createdAt;
    // A live refresh token keeps the client signed in; without one, it lasts
    // only as long as its newest access token.
    const expiresAt =
      maxDate(refresh.map((t) => t.expiresAt)) ??
      maxDate(access.map((t) => t.expiresAt)) ??
      null;
    return {
      kind: "oauth-client",
      id: clientId,
      label: nameOf.get(clientId) || unknownName({ thing: "application" }),
      userAgent: null,
      ipAddress: null,
      createdAt,
      lastActiveAt,
      expiresAt,
      scopes: [...scopes].toSorted(),
      offlineAccess: refresh.some((t) =>
        t.scopes.includes(OFFLINE_ACCESS_SCOPE),
      ),
      current: false,
    };
  });

  return [...browser, ...oauth].toSorted((a, b) => {
    if (a.current !== b.current) return a.current ? -1 : 1;
    return b.lastActiveAt.getTime() - a.lastActiveAt.getTime();
  });
}

// ---------------------------------------------------------------------------
// Database operations
// ---------------------------------------------------------------------------

/** List every live sign-in of one account (browser sessions + OAuth clients). */
export async function listAccountSessions({
  db,
  userId,
  currentSessionId,
  now = new Date(),
}: {
  db: SafeDatabase<typeof schema>;
  userId: string;
  currentSessionId?: string;
  now?: Date;
}): Promise<AccountSession[]> {
  return db.transaction(async (tx) => {
    const sessions = await tx
      .select({
        id: schema.session.id,
        createdAt: schema.session.createdAt,
        updatedAt: schema.session.updatedAt,
        expiresAt: schema.session.expiresAt,
        ipAddress: schema.session.ipAddress,
        userAgent: schema.session.userAgent,
      })
      .from(schema.session)
      .where(
        and(
          eq(schema.session.userId, userId),
          gt(schema.session.expiresAt, now),
        ),
      );

    const consents = await tx
      .select({
        clientId: schema.oauthConsent.clientId,
        scopes: schema.oauthConsent.scopes,
        createdAt: schema.oauthConsent.createdAt,
        updatedAt: schema.oauthConsent.updatedAt,
      })
      .from(schema.oauthConsent)
      .where(eq(schema.oauthConsent.userId, userId));

    const tokenColumns = {
      clientId: schema.oauthAccessToken.clientId,
      createdAt: schema.oauthAccessToken.createdAt,
      expiresAt: schema.oauthAccessToken.expiresAt,
      scopes: schema.oauthAccessToken.scopes,
    };
    const accessTokens = await tx
      .select(tokenColumns)
      .from(schema.oauthAccessToken)
      .where(
        and(
          eq(schema.oauthAccessToken.userId, userId),
          isNull(schema.oauthAccessToken.revoked),
          gt(schema.oauthAccessToken.expiresAt, now),
        ),
      );
    const refreshTokens = await tx
      .select({
        clientId: schema.oauthRefreshToken.clientId,
        createdAt: schema.oauthRefreshToken.createdAt,
        expiresAt: schema.oauthRefreshToken.expiresAt,
        scopes: schema.oauthRefreshToken.scopes,
      })
      .from(schema.oauthRefreshToken)
      .where(
        and(
          eq(schema.oauthRefreshToken.userId, userId),
          isNull(schema.oauthRefreshToken.revoked),
          gt(schema.oauthRefreshToken.expiresAt, now),
        ),
      );

    const clientIds = [
      ...new Set([
        ...consents.map((c) => c.clientId),
        ...accessTokens.map((t) => t.clientId),
        ...refreshTokens.map((t) => t.clientId),
      ]),
    ];
    const clients =
      clientIds.length === 0
        ? []
        : await tx
            .select({
              clientId: schema.oauthClient.clientId,
              name: schema.oauthClient.name,
            })
            .from(schema.oauthClient)
            .where(inArray(schema.oauthClient.clientId, clientIds));

    return buildAccountSessionList({
      sessions,
      consents,
      accessTokens,
      refreshTokens,
      clients,
      currentSessionId,
    });
  });
}

/**
 * End the OAuth grants that are bound to the given browser sessions, mirroring
 * Better Auth's own sign-out cleanup (which only runs when IT deletes the
 * session): every access token issued in the session, and every refresh token
 * WITHOUT `offline_access` (OIDC Back-Channel Logout 1.0 §2.7). An
 * `offline_access` refresh token deliberately outlives the browser session; it
 * stays listed as a connected app and is revoked by revoking that client.
 */
async function revokeSessionBoundTokens({
  tx,
  sessionIds,
}: {
  tx: Runner;
  sessionIds: string[];
}): Promise<void> {
  if (sessionIds.length === 0) return;
  const boundRefresh = await tx
    .select({
      id: schema.oauthRefreshToken.id,
      scopes: schema.oauthRefreshToken.scopes,
    })
    .from(schema.oauthRefreshToken)
    .where(inArray(schema.oauthRefreshToken.sessionId, sessionIds));
  const refreshIds = boundRefresh
    .filter((t) => !t.scopes.includes(OFFLINE_ACCESS_SCOPE))
    .map((t) => t.id);

  // Access tokens first: they reference refresh tokens (`refresh_id`, no
  // cascade), so a refresh token can only go once its access tokens are gone.
  await tx
    .delete(schema.oauthAccessToken)
    .where(
      refreshIds.length === 0
        ? inArray(schema.oauthAccessToken.sessionId, sessionIds)
        : or(
            inArray(schema.oauthAccessToken.sessionId, sessionIds),
            inArray(schema.oauthAccessToken.refreshId, refreshIds),
          ),
    );
  if (refreshIds.length > 0) {
    await tx
      .delete(schema.oauthRefreshToken)
      .where(inArray(schema.oauthRefreshToken.id, refreshIds));
  }
}

/**
 * Revoke one browser session of `userId`. Scoped to the owner in SQL, so a
 * session id belonging to another account matches nothing. Returns the
 * deleted session ids (empty when nothing matched) for cache invalidation.
 */
export async function revokeBrowserSession({
  db,
  userId,
  sessionId,
}: {
  db: SafeDatabase<typeof schema>;
  userId: string;
  sessionId: string;
}): Promise<string[]> {
  return db.transaction(async (tx) => {
    const owned = await tx
      .select({ id: schema.session.id })
      .from(schema.session)
      .where(
        and(eq(schema.session.id, sessionId), eq(schema.session.userId, userId)),
      );
    if (owned.length === 0) return [];
    await revokeSessionBoundTokens({ tx, sessionIds: [sessionId] });
    const deleted = await tx
      .delete(schema.session)
      .where(
        and(eq(schema.session.id, sessionId), eq(schema.session.userId, userId)),
      )
      .returning({ id: schema.session.id });
    return deleted.map((d) => d.id);
  });
}

/** Delete every token + consent of the given clients for one user (or all users). */
async function deleteClientGrants({
  tx,
  clientIds,
  userId,
}: {
  tx: Runner;
  clientIds: string[];
  userId?: string;
}): Promise<number> {
  if (clientIds.length === 0) return 0;

  const access = await tx
    .delete(schema.oauthAccessToken)
    .where(
      and(
        inArray(schema.oauthAccessToken.clientId, clientIds),
        userId === undefined ? undefined : eq(schema.oauthAccessToken.userId, userId),
      ),
    )
    .returning({ id: schema.oauthAccessToken.id });
  const refresh = await tx
    .delete(schema.oauthRefreshToken)
    .where(
      and(
        inArray(schema.oauthRefreshToken.clientId, clientIds),
        userId === undefined ? undefined : eq(schema.oauthRefreshToken.userId, userId),
      ),
    )
    .returning({ id: schema.oauthRefreshToken.id });
  const consent = await tx
    .delete(schema.oauthConsent)
    .where(
      and(
        inArray(schema.oauthConsent.clientId, clientIds),
        userId === undefined ? undefined : eq(schema.oauthConsent.userId, userId),
      ),
    )
    .returning({ id: schema.oauthConsent.id });
  return access.length + refresh.length + consent.length;
}

/**
 * Revoke one OAuth / MCP client for `userId`: its consent AND every access and
 * refresh token it holds for the user, so the bearer token and the refresh
 * grant both stop working immediately. Returns whether anything was revoked.
 */
export async function revokeOAuthClientGrant({
  db,
  userId,
  clientId,
}: {
  db: SafeDatabase<typeof schema>;
  userId: string;
  clientId: string;
}): Promise<boolean> {
  return db.transaction(async (tx) => {
    const removed = await deleteClientGrants({
      tx,
      clientIds: [clientId],
      userId,
    });
    return removed > 0;
  });
}

/**
 * "Sign out everywhere": revoke every browser session of `userId` except
 * `exceptSessionId` (the caller's own, when set) and, with
 * `includeOAuthClients`, every OAuth client grant. Returns what was revoked;
 * the browser session ids feed the cookie-cache revocation marker.
 */
export async function revokeAllAccountSessions({
  db,
  userId,
  exceptSessionId,
  includeOAuthClients,
}: {
  db: SafeDatabase<typeof schema>;
  userId: string;
  exceptSessionId?: string;
  includeOAuthClients: boolean;
}): Promise<{ browserSessionIds: string[]; oauthClientIds: string[] }> {
  return db.transaction(async (tx) => {
    const sessionFilter = and(
      eq(schema.session.userId, userId),
      exceptSessionId === undefined
        ? undefined
        : ne(schema.session.id, exceptSessionId),
    );
    const sessions = await tx
      .select({ id: schema.session.id })
      .from(schema.session)
      .where(sessionFilter);
    const sessionIds = sessions.map((s) => s.id);

    let oauthClientIds: string[] = [];
    if (includeOAuthClients) {
      oauthClientIds = await grantedClientIds({ tx, userId });
      await deleteClientGrants({ tx, clientIds: oauthClientIds, userId });
    }

    await revokeSessionBoundTokens({ tx, sessionIds });
    if (sessionIds.length > 0) {
      await tx
        .delete(schema.session)
        .where(
          and(
            eq(schema.session.userId, userId),
            inArray(schema.session.id, sessionIds),
          ),
        );
    }
    return { browserSessionIds: sessionIds, oauthClientIds };
  });
}

/**
 * End EVERY credential of `userId` inside the caller's transaction: all
 * browser sessions (and their session-bound OAuth tokens), every OAuth / MCP
 * grant of every client, every personal access token, and every OAuth client
 * the user registered (disabled, with the grants of all users). Used when an
 * account changes hands (`takeOverBootstrapAccount`), is deleted, or gets a new
 * password through a reset: nothing minted before may survive. Returns what was
 * revoked; the browser session ids feed the cookie-cache revocation marker.
 *
 * `keepOwnedOAuthClients` leaves the clients the user registered (and other
 * people's grants for them) alone: a password reset ends the user's own access,
 * it does not break an AI tool a colleague connected.
 */
export async function revokeEveryCredentialOfUser({
  tx,
  userId,
  now,
  keepOwnedOAuthClients = false,
}: {
  tx: Runner;
  userId: string;
  now: Date;
  keepOwnedOAuthClients?: boolean;
}): Promise<{
  browserSessionIds: string[];
  oauthClientIds: string[];
  ownedOAuthClientIds: string[];
  personalAccessTokenIds: string[];
}> {
  const sessions = await tx
    .select({ id: schema.session.id })
    .from(schema.session)
    .where(eq(schema.session.userId, userId));
  const browserSessionIds = sessions.map((s) => s.id);
  await revokeSessionBoundTokens({ tx, sessionIds: browserSessionIds });
  if (browserSessionIds.length > 0) {
    await tx.delete(schema.session).where(eq(schema.session.userId, userId));
  }

  const oauthClientIds = await grantedClientIds({ tx, userId });
  await deleteClientGrants({ tx, clientIds: oauthClientIds, userId });

  const owned = keepOwnedOAuthClients
    ? []
    : await tx
        .select({ clientId: schema.oauthClient.clientId })
        .from(schema.oauthClient)
        .where(eq(schema.oauthClient.userId, userId));
  const ownedOAuthClientIds = owned.map((c) => c.clientId);
  if (ownedOAuthClientIds.length > 0) {
    await deleteClientGrants({ tx, clientIds: ownedOAuthClientIds });
    await tx
      .update(schema.oauthClient)
      .set({ disabled: true })
      .where(inArray(schema.oauthClient.clientId, ownedOAuthClientIds));
  }

  const tokens = await tx
    .update(schema.personalAccessToken)
    .set({ revokedAt: now })
    .where(
      and(
        eq(schema.personalAccessToken.userId, userId),
        isNull(schema.personalAccessToken.revokedAt),
      ),
    )
    .returning({ id: schema.personalAccessToken.id });

  return {
    browserSessionIds,
    oauthClientIds,
    ownedOAuthClientIds,
    personalAccessTokenIds: tokens.map((t) => t.id),
  };
}

/** Client ids the user has a consent or any (even expired) token for. */
async function grantedClientIds({
  tx,
  userId,
}: {
  tx: Runner;
  userId: string;
}): Promise<string[]> {
  const rows = [
    ...(await tx
      .selectDistinct({ clientId: schema.oauthConsent.clientId })
      .from(schema.oauthConsent)
      .where(eq(schema.oauthConsent.userId, userId))),
    ...(await tx
      .selectDistinct({ clientId: schema.oauthAccessToken.clientId })
      .from(schema.oauthAccessToken)
      .where(eq(schema.oauthAccessToken.userId, userId))),
    ...(await tx
      .selectDistinct({ clientId: schema.oauthRefreshToken.clientId })
      .from(schema.oauthRefreshToken)
      .where(eq(schema.oauthRefreshToken.userId, userId))),
  ];
  return [...new Set(rows.map((r) => r.clientId))];
}

/** Every registered OAuth client with usage stats (admin view). */
export async function listOAuthClients({
  db,
  now = new Date(),
}: {
  db: SafeDatabase<typeof schema>;
  now?: Date;
}): Promise<OAuthClientSummary[]> {
  return db.transaction(async (tx) => {
    const clients = await tx
      .select({
        clientId: schema.oauthClient.clientId,
        name: schema.oauthClient.name,
        userId: schema.oauthClient.userId,
        redirectUris: schema.oauthClient.redirectUris,
        createdAt: schema.oauthClient.createdAt,
        disabled: schema.oauthClient.disabled,
      })
      .from(schema.oauthClient);

    const consentUsers = await tx
      .selectDistinct({
        clientId: schema.oauthConsent.clientId,
        userId: schema.oauthConsent.userId,
      })
      .from(schema.oauthConsent);
    const accessUsers = await tx
      .select({
        clientId: schema.oauthAccessToken.clientId,
        userId: schema.oauthAccessToken.userId,
        createdAt: schema.oauthAccessToken.createdAt,
      })
      .from(schema.oauthAccessToken)
      .where(
        and(
          isNull(schema.oauthAccessToken.revoked),
          gt(schema.oauthAccessToken.expiresAt, now),
        ),
      );
    const refreshUsers = await tx
      .select({
        clientId: schema.oauthRefreshToken.clientId,
        userId: schema.oauthRefreshToken.userId,
        createdAt: schema.oauthRefreshToken.createdAt,
      })
      .from(schema.oauthRefreshToken)
      .where(
        and(
          isNull(schema.oauthRefreshToken.revoked),
          gt(schema.oauthRefreshToken.expiresAt, now),
        ),
      );

    return clients
      .map((client) => {
        const users = new Set<string>();
        for (const row of [...consentUsers, ...accessUsers, ...refreshUsers]) {
          if (row.clientId === client.clientId && row.userId) {
            users.add(row.userId);
          }
        }
        const lastActiveAt =
          maxDate(
            [...accessUsers, ...refreshUsers]
              .filter((t) => t.clientId === client.clientId)
              .map((t) => t.createdAt),
          ) ?? null;
        return {
          clientId: client.clientId,
          name: client.name,
          dynamicallyRegistered: client.userId === null,
          redirectUris: client.redirectUris,
          createdAt: client.createdAt,
          connectedUsers: users.size,
          lastActiveAt,
          disabled: client.disabled ?? false,
        };
      })
      .toSorted(
        (a, b) =>
          (b.lastActiveAt?.getTime() ?? 0) - (a.lastActiveAt?.getTime() ?? 0),
      );
  });
}

/**
 * Delete an OAuth client entirely: every user's tokens and consents, then the
 * client registration itself (its resource links cascade). The client can no
 * longer authorize, refresh, or call the MCP endpoint, and must re-register.
 */
export async function deleteOAuthClient({
  db,
  clientId,
}: {
  db: SafeDatabase<typeof schema>;
  clientId: string;
}): Promise<boolean> {
  return db.transaction(async (tx) => {
    await deleteClientGrants({ tx, clientIds: [clientId] });
    const deleted = await tx
      .delete(schema.oauthClient)
      .where(eq(schema.oauthClient.clientId, clientId))
      .returning({ id: schema.oauthClient.id });
    return deleted.length > 0;
  });
}

/**
 * The session operations the auth router uses, bound to one database. An
 * injectable seam so router tests can pin WHICH account each procedure acts on
 * (the authorization decision) without a database.
 */
export interface AccountSessionService {
  list(args: {
    userId: string;
    currentSessionId?: string;
  }): Promise<AccountSession[]>;
  revokeBrowserSession(args: {
    userId: string;
    sessionId: string;
  }): Promise<string[]>;
  revokeOAuthClient(args: { userId: string; clientId: string }): Promise<boolean>;
  revokeAll(args: {
    userId: string;
    exceptSessionId?: string;
    includeOAuthClients: boolean;
  }): Promise<{ browserSessionIds: string[]; oauthClientIds: string[] }>;
  listOAuthClients(): Promise<OAuthClientSummary[]>;
  deleteOAuthClient(args: { clientId: string }): Promise<boolean>;
}

export function createAccountSessionService({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): AccountSessionService {
  return {
    list: ({ userId, currentSessionId }) =>
      listAccountSessions({ db, userId, currentSessionId }),
    revokeBrowserSession: ({ userId, sessionId }) =>
      revokeBrowserSession({ db, userId, sessionId }),
    revokeOAuthClient: ({ userId, clientId }) =>
      revokeOAuthClientGrant({ db, userId, clientId }),
    revokeAll: ({ userId, exceptSessionId, includeOAuthClients }) =>
      revokeAllAccountSessions({
        db,
        userId,
        exceptSessionId,
        includeOAuthClients,
      }),
    listOAuthClients: () => listOAuthClients({ db }),
    deleteOAuthClient: ({ clientId }) => deleteOAuthClient({ db, clientId }),
  };
}
