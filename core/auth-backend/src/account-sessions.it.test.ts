/**
 * "Sessions & connected apps" against a REAL Postgres (the plugin's own
 * migrations) and a REAL Better Auth instance with the MCP OAuth provider.
 *
 * Proves that revocation stops every credential path, not just a row:
 * - a revoked browser session no longer authenticates (DB read AND the
 *   cookie-cache copy, via the shared revocation marker);
 * - a revoked OAuth client's bearer token fails introspection and its refresh
 *   token is refused by Better Auth's refresh grant;
 * - "sign out everywhere" keeps the current session and does not leave
 *   `offline_access` tokens alive;
 * - an id belonging to another user revokes nothing.
 *
 * Two pods are simulated by two independent pools on the same schema: a
 * revocation on pod A takes effect on pod B (state-and-scale question 2).
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import { betterAuth } from "better-auth";
import type { BetterAuthPlugin } from "better-auth/types";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { jwt } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import type { CacheManager, CacheProvider } from "@checkstack/cache-api";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";
import {
  listAccountSessions,
  revokeAllAccountSessions,
  revokeBrowserSession,
  revokeOAuthClientGrant,
  deleteOAuthClient,
  listOAuthClients,
  SESSION_COOKIE_CACHE_MAX_AGE_SECONDS,
} from "./account-sessions";
import { buildMcpProviderOptions } from "./mcp-provider-options";
import { hashOAuthToken, introspectOpaqueToken } from "./oauth-branch";
import { createAuthCache } from "./auth-cache";
import { resolveLiveBrowserSession } from "./browser-session-guard";

/**
 * The backend's plugin loader strips `"public".` schema qualifiers from
 * migration SQL before running it (`stripPublicSchemaFromMigrations`), so every
 * table resolves through the plugin schema's search_path. Mirror that here on a
 * temp copy, never on the checked-in files.
 */
function runtimeMigrationsFolder(): string {
  const source = path.join(import.meta.dir, "..", "drizzle");
  const target = fs.mkdtempSync(path.join(os.tmpdir(), "auth-migrations-"));
  fs.cpSync(source, target, { recursive: true });
  for (const file of fs.readdirSync(target)) {
    if (!file.endsWith(".sql")) continue;
    const filePath = path.join(target, file);
    const content = fs.readFileSync(filePath, "utf8");
    fs.writeFileSync(filePath, content.replaceAll('"public".', ""), "utf8");
  }
  return target;
}


const PG_URL =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://postgres:postgres@localhost:5432/postgres";
const SCHEMA = `it_account_sessions_${crypto.randomUUID().replace(/-/g, "")}`;
const BASE_URL = "http://localhost:3000";
const MCP_RESOURCE = `${BASE_URL}/api/ai/mcp`;
const CLIENT_ID = "it-mcp-client";
const OTHER_CLIENT_ID = "it-other-client";

type Db = SafeDatabase<typeof schema>;

function makePod(): { pool: Pool; db: Db } {
  const pool = new Pool({
    connectionString: PG_URL,
    options: `-c search_path=${SCHEMA}`,
  });
  return { pool, db: drizzle(pool, { schema }) as unknown as Db };
}

/** One shared cache backend, as Redis would be for every pod. */
function sharedCacheManager(): CacheManager {
  const store = new Map<string, unknown>();
  const provider: CacheProvider = {
    get: async <T>({ key }: { key: string }) => store.get(key) as T | undefined,
    set: async ({ key, value }) => {
      store.set(key, value);
    },
    delete: async ({ key }) => {
      store.delete(key);
    },
    deleteByPrefix: async () => 0,
    has: async ({ key }) => store.has(key),
  };
  return { getProvider: () => provider } as unknown as CacheManager;
}

const silentLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as never;

function buildAuth(db: Db) {
  return betterAuth({
    secret: "it-secret-it-secret-it-secret-it-secret",
    baseURL: BASE_URL,
    basePath: "/api/auth",
    database: drizzleAdapter(db, { provider: "pg", schema: { ...schema } }),
    emailAndPassword: { enabled: true, autoSignIn: true },
    session: {
      cookieCache: {
        enabled: true,
        maxAge: SESSION_COOKIE_CACHE_MAX_AGE_SECONDS,
      },
    },
    rateLimit: { enabled: false },
    plugins: [
      jwt({ disableSettingJwtHeader: true }),
      mcp(
        buildMcpProviderOptions({
          baseUrl: BASE_URL,
          allowDynamicClientRegistration: false,
          accessRuleIds: [],
          hashToken: (token) => hashOAuthToken(token),
        }),
      ),
      // Same cast as index.ts: better-auth 1.7's plugin factory types don't
      // structurally satisfy BetterAuthPlugin under tsgo; runtime is fine.
    ] as BetterAuthPlugin[],
  });
}

/** Turn a sign-in response's Set-Cookie headers into a Cookie request header. */
function cookieHeaderFrom(response: Response): Headers {
  const cookies = response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  return new Headers({ cookie: cookies });
}

describe.skipIf(!process.env.CHECKSTACK_IT)(
  "sessions & connected apps (real Postgres + Better Auth)",
  () => {
    let admin: Pool;
    let podA: { pool: Pool; db: Db };
    let podB: { pool: Pool; db: Db };
    let authA: ReturnType<typeof buildAuth>;
    let authB: ReturnType<typeof buildAuth>;
    const cacheManager = sharedCacheManager();
    const cacheA = createAuthCache({ cacheManager, logger: silentLogger });
    const cacheB = createAuthCache({ cacheManager, logger: silentLogger });

    beforeAll(async () => {
      admin = new Pool({ connectionString: PG_URL });
      await admin.query(`CREATE SCHEMA "${SCHEMA}"`);
      const client = await admin.connect();
      try {
        await client.query(`SET search_path = "${SCHEMA}"`);
        await migrate(drizzle(client), {
          migrationsFolder: runtimeMigrationsFolder(),
          migrationsSchema: SCHEMA,
        });
      } finally {
        await client.query("RESET search_path");
        client.release();
      }
      podA = makePod();
      podB = makePod();
      authA = buildAuth(podA.db);
      authB = buildAuth(podB.db);
    });

    afterAll(async () => {
      await podA?.pool.end();
      await podB?.pool.end();
      await admin.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
      await admin.end();
    });

    async function signUp(email: string): Promise<{
      userId: string;
      headers: Headers;
      sessionId: string;
    }> {
      const response = await authA.api.signUpEmail({
        body: { email, password: "correct-horse-battery", name: email },
        asResponse: true,
      });
      expect(response.status).toBe(200);
      return sessionOf(cookieHeaderFrom(response));
    }

    async function signIn(email: string) {
      const response = await authA.api.signInEmail({
        body: { email, password: "correct-horse-battery" },
        asResponse: true,
      });
      expect(response.status).toBe(200);
      return sessionOf(cookieHeaderFrom(response));
    }

    async function sessionOf(headers: Headers) {
      const current = await authA.api.getSession({
        headers,
        query: { disableCookieCache: true },
      });
      if (!current) throw new Error("sign-in produced no session");
      return { userId: current.user.id, headers, sessionId: current.session.id };
    }

    /** Authenticate a browser request on a pod the way index.ts does. */
    async function authenticates({
      auth,
      cache,
      headers,
      useCookieCache,
    }: {
      auth: ReturnType<typeof buildAuth>;
      cache: typeof cacheA;
      headers: Headers;
      useCookieCache: boolean;
    }): Promise<boolean> {
      const session = await resolveLiveBrowserSession({
        getSession: () =>
          auth.api.getSession({
            headers,
            query: { disableCookieCache: !useCookieCache },
          }),
        isSessionRevoked: (id) => cache.isSessionRevoked(id),
      });
      return session !== undefined;
    }

    async function ensureClient(clientId: string, name: string) {
      await podA.db
        .insert(schema.oauthClient)
        .values({
          id: crypto.randomUUID(),
          clientId,
          name,
          redirectUris: ["http://127.0.0.1:33418/callback"],
          tokenEndpointAuthMethod: "none",
          grantTypes: ["authorization_code", "refresh_token"],
          responseTypes: ["code"],
          scopes: ["openid", "offline_access", "checkstack:read"],
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        .onConflictDoNothing();
      // Link the client to the MCP resource, as registration does, so the
      // refresh grant's resource-binding check passes.
      await podA.db
        .insert(schema.oauthResource)
        .values({
          id: crypto.randomUUID(),
          identifier: MCP_RESOURCE,
          name: "Checkstack MCP",
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        .onConflictDoNothing();
      await podA.db
        .insert(schema.oauthClientResource)
        .values({
          id: crypto.randomUUID(),
          clientId,
          resourceId: MCP_RESOURCE,
          createdAt: new Date(),
        })
        .onConflictDoNothing();
    }

    /**
     * Issue an access + refresh token pair for (user, client) directly in the
     * provider's tables, exactly as Better Auth stores them (hashed). Returns
     * the RAW values a client would hold.
     */
    async function issueTokens({
      userId,
      clientId,
      sessionId,
      offline,
    }: {
      userId: string;
      clientId: string;
      sessionId: string | null;
      offline: boolean;
    }) {
      const rawAccess = `at_${crypto.randomUUID()}`;
      const rawRefresh = `rt_${crypto.randomUUID()}`;
      const scopes = ["openid", "checkstack:read"];
      if (offline) scopes.push("offline_access");
      const now = new Date();
      const refreshId = crypto.randomUUID();
      const resources = [MCP_RESOURCE];
      await podA.db.insert(schema.oauthRefreshToken).values({
        id: refreshId,
        token: hashOAuthToken(rawRefresh),
        clientId,
        sessionId,
        userId,
        resources,
        scopes,
        authTime: now,
        createdAt: now,
        expiresAt: new Date(now.getTime() + 30 * 86_400_000),
      });
      await podA.db.insert(schema.oauthAccessToken).values({
        id: crypto.randomUUID(),
        token: hashOAuthToken(rawAccess),
        clientId,
        sessionId,
        userId,
        refreshId,
        resources,
        scopes,
        createdAt: now,
        expiresAt: new Date(now.getTime() + 3_600_000),
      });
      await podA.db
        .insert(schema.oauthConsent)
        .values({
          id: crypto.randomUUID(),
          clientId,
          userId,
          scopes,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
      return { rawAccess, rawRefresh };
    }

    /** Run Better Auth's refresh grant (as an MCP client would) on a pod. */
    async function refresh({
      auth,
      clientId,
      rawRefresh,
    }: {
      auth: ReturnType<typeof buildAuth>;
      clientId: string;
      rawRefresh: string;
    }): Promise<number> {
      return (await refreshGrant({ auth, clientId, rawRefresh })).status;
    }

    async function refreshGrant({
      auth,
      clientId,
      rawRefresh,
    }: {
      auth: ReturnType<typeof buildAuth>;
      clientId: string;
      rawRefresh: string;
    }): Promise<{
      status: number;
      accessToken?: string;
      refreshToken?: string;
    }> {
      const response = await auth.handler(
        new Request(`${BASE_URL}/api/auth/oauth2/token`, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            grant_type: "refresh_token",
            refresh_token: rawRefresh,
            client_id: clientId,
            resource: MCP_RESOURCE,
          }),
        }),
      );
      if (response.status !== 200) return { status: response.status };
      const body = (await response.json()) as {
        access_token: string;
        refresh_token: string;
      };
      return {
        status: 200,
        accessToken: body.access_token,
        refreshToken: body.refresh_token,
      };
    }

    const bearerWorks = async ({ db, raw }: { db: Db; raw: string }) =>
      (await introspectOpaqueToken({ db, token: raw })) !== undefined;

    it("revoking a browser session ends it on every pod, cookie cache included", async () => {
      const laptop = await signUp("alice@example.com");
      const phone = await signIn("alice@example.com");
      // Warm pod B's cookie cache view of the phone session.
      expect(
        await authenticates({
          auth: authB,
          cache: cacheB,
          headers: phone.headers,
          useCookieCache: true,
        }),
      ).toBe(true);

      const revokedIds = await revokeBrowserSession({
        db: podA.db,
        userId: laptop.userId,
        sessionId: phone.sessionId,
      });
      await cacheA.markSessionsRevoked(revokedIds);
      expect(revokedIds).toEqual([phone.sessionId]);

      // Pod B, database read: the session row is gone.
      expect(
        await authenticates({
          auth: authB,
          cache: cacheB,
          headers: phone.headers,
          useCookieCache: false,
        }),
      ).toBe(false);
      // Pod B, signed cookie cache: Better Auth alone would still accept it...
      expect(
        await authB.api.getSession({ headers: phone.headers }),
      ).not.toBeNull();
      // ...but the shared revocation marker rejects it.
      expect(
        await authenticates({
          auth: authB,
          cache: cacheB,
          headers: phone.headers,
          useCookieCache: true,
        }),
      ).toBe(false);
      // The laptop session is untouched.
      expect(
        await authenticates({
          auth: authB,
          cache: cacheB,
          headers: laptop.headers,
          useCookieCache: true,
        }),
      ).toBe(true);
    });

    it("revoking a browser session ends its session-bound OAuth tokens, but lists offline ones", async () => {
      await ensureClient(CLIENT_ID, "opencode");
      const desk = await signUp("carol@example.com");
      const bound = await issueTokens({
        userId: desk.userId,
        clientId: CLIENT_ID,
        sessionId: desk.sessionId,
        offline: false,
      });
      await ensureClient(OTHER_CLIENT_ID, "Claude Code");
      const offline = await issueTokens({
        userId: desk.userId,
        clientId: OTHER_CLIENT_ID,
        sessionId: desk.sessionId,
        offline: true,
      });

      await revokeBrowserSession({
        db: podA.db,
        userId: desk.userId,
        sessionId: desk.sessionId,
      });

      expect(await bearerWorks({ db: podB.db, raw: bound.rawAccess })).toBe(
        false,
      );
      expect(
        await refresh({
          auth: authB,
          clientId: CLIENT_ID,
          rawRefresh: bound.rawRefresh,
        }),
      ).toBeGreaterThanOrEqual(400);

      // The offline_access grant outlives the browser session by design, and
      // it stays VISIBLE as a connected app (never silent).
      const listed = await listAccountSessions({
        db: podB.db,
        userId: desk.userId,
      });
      expect(
        listed
          .map((s) => [s.kind, s.id, s.offlineAccess, s.expiresAt !== null])
          .toSorted(),
      ).toEqual([
        // Session-bound client: no live token left; its consent row still
        // lists it (so it can be revoked), with nothing expiring.
        ["oauth-client", CLIENT_ID, false, false],
        // offline_access client: still signed in, flagged as such.
        ["oauth-client", OTHER_CLIENT_ID, true, true],
      ]);
      expect(
        await refresh({
          auth: authB,
          clientId: OTHER_CLIENT_ID,
          rawRefresh: offline.rawRefresh,
        }),
      ).toBe(200);
    });

    it("revoking an OAuth client kills its bearer token AND refresh token on every pod", async () => {
      await ensureClient(CLIENT_ID, "opencode");
      const user = await signUp("dave@example.com");
      const tokens = await issueTokens({
        userId: user.userId,
        clientId: CLIENT_ID,
        sessionId: null,
        offline: true,
      });
      expect(await bearerWorks({ db: podB.db, raw: tokens.rawAccess })).toBe(
        true,
      );
      // Positive control: Better Auth's own refresh grant accepts the token
      // and mints a fresh pair, so the failures below are real revocations.
      const minted = await refreshGrant({
        auth: authA,
        clientId: CLIENT_ID,
        rawRefresh: tokens.rawRefresh,
      });
      expect(minted.status).toBe(200);
      expect(
        await bearerWorks({ db: podB.db, raw: minted.accessToken ?? "" }),
      ).toBe(true);

      expect(
        await revokeOAuthClientGrant({
          db: podA.db,
          userId: user.userId,
          clientId: CLIENT_ID,
        }),
      ).toBe(true);

      expect(await bearerWorks({ db: podB.db, raw: tokens.rawAccess })).toBe(
        false,
      );
      expect(
        await bearerWorks({ db: podB.db, raw: minted.accessToken ?? "" }),
      ).toBe(false);
      expect(
        await refresh({
          auth: authB,
          clientId: CLIENT_ID,
          rawRefresh: minted.refreshToken ?? "",
        }),
      ).toBeGreaterThanOrEqual(400);
      const consent = await podB.db
        .select()
        .from(schema.oauthConsent)
        .where(eq(schema.oauthConsent.userId, user.userId));
      expect(consent).toHaveLength(0);
    });

    it("a user cannot revoke another user's session or client grant", async () => {
      await ensureClient(CLIENT_ID, "opencode");
      const victim = await signUp("erin@example.com");
      const attacker = await signUp("mallory@example.com");
      const tokens = await issueTokens({
        userId: victim.userId,
        clientId: CLIENT_ID,
        sessionId: null,
        offline: true,
      });

      expect(
        await revokeBrowserSession({
          db: podA.db,
          userId: attacker.userId,
          sessionId: victim.sessionId,
        }),
      ).toEqual([]);
      expect(
        await revokeOAuthClientGrant({
          db: podA.db,
          userId: attacker.userId,
          clientId: CLIENT_ID,
        }),
      ).toBe(false);

      expect(
        await authenticates({
          auth: authB,
          cache: cacheB,
          headers: victim.headers,
          useCookieCache: false,
        }),
      ).toBe(true);
      expect(await bearerWorks({ db: podB.db, raw: tokens.rawAccess })).toBe(
        true,
      );
      const attackerView = await listAccountSessions({
        db: podB.db,
        userId: attacker.userId,
      });
      expect(attackerView.map((s) => s.id)).toEqual([attacker.sessionId]);
    });

    it("sign out everywhere keeps the current session and leaves no offline token alive", async () => {
      await ensureClient(CLIENT_ID, "opencode");
      const current = await signUp("frank@example.com");
      const other = await signIn("frank@example.com");
      const tokens = await issueTokens({
        userId: current.userId,
        clientId: CLIENT_ID,
        sessionId: other.sessionId,
        offline: true,
      });

      const result = await revokeAllAccountSessions({
        db: podA.db,
        userId: current.userId,
        exceptSessionId: current.sessionId,
        includeOAuthClients: true,
      });
      await cacheA.markSessionsRevoked(result.browserSessionIds);
      expect(result).toEqual({
        browserSessionIds: [other.sessionId],
        oauthClientIds: [CLIENT_ID],
      });

      expect(
        await authenticates({
          auth: authB,
          cache: cacheB,
          headers: current.headers,
          useCookieCache: true,
        }),
      ).toBe(true);
      expect(
        await authenticates({
          auth: authB,
          cache: cacheB,
          headers: other.headers,
          useCookieCache: true,
        }),
      ).toBe(false);
      expect(await bearerWorks({ db: podB.db, raw: tokens.rawAccess })).toBe(
        false,
      );
      expect(
        await refresh({
          auth: authB,
          clientId: CLIENT_ID,
          rawRefresh: tokens.rawRefresh,
        }),
      ).toBeGreaterThanOrEqual(400);
      const listed = await listAccountSessions({
        db: podB.db,
        userId: current.userId,
        currentSessionId: current.sessionId,
      });
      expect(listed.map((s) => [s.id, s.current])).toEqual([
        [current.sessionId, true],
      ]);
    });

    it("deleting an OAuth client removes every user's grant and the registration", async () => {
      const clientId = "it-doomed-client";
      await ensureClient(clientId, "Doomed");
      const a = await signUp("gina@example.com");
      const b = await signUp("hank@example.com");
      const ta = await issueTokens({
        userId: a.userId,
        clientId,
        sessionId: null,
        offline: true,
      });
      const tb = await issueTokens({
        userId: b.userId,
        clientId,
        sessionId: null,
        offline: true,
      });
      const before = (await listOAuthClients({ db: podB.db })).find(
        (c) => c.clientId === clientId,
      );
      expect(before?.connectedUsers).toBe(2);

      expect(await deleteOAuthClient({ db: podA.db, clientId })).toBe(true);

      expect(await bearerWorks({ db: podB.db, raw: ta.rawAccess })).toBe(false);
      expect(await bearerWorks({ db: podB.db, raw: tb.rawAccess })).toBe(false);
      expect(
        (await listOAuthClients({ db: podB.db })).some(
          (c) => c.clientId === clientId,
        ),
      ).toBe(false);
    });
  },
);
