/**
 * The FULL GitHub OAuth callback round trip against REAL Postgres and REAL
 * better-auth routes, with only the provider's network mocked.
 *
 * The other account-linking suites drive `handleOAuthUserInfo` through a
 * synthetic endpoint, which skips the parts of the callback a browser actually
 * goes through: `/sign-in/social` / `/link-social` minting a signed OAuth
 * state, `parseState` verifying the state cookie, `exchangeOAuthCallback`
 * swapping the code for a token, and the callback's error mapping. This suite
 * runs that whole path so the properties the fake endpoint cannot see are
 * pinned:
 *
 * - a Connect (`linkSocial`) round trip links the GitHub identity and redirects
 *   to the settings URL the browser asked for (resolved via `resolveRoute`);
 * - an implicit email match throws better-auth's `APIError` FOUND, which the
 *   callback treats as a REDIRECT (the waiting page, with the link-flow
 *   cookie), never as a failure;
 * - a Connect from a session of an account still on its administrator-set
 *   password is refused as a redirect to the auth error page with a code, not
 *   as a raw 403 JSON body;
 * - a real failure (a rejected authorization code) surfaces readable on the
 *   error page instead of being swallowed.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { and, eq } from "drizzle-orm";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { authRoutes, BOOTSTRAP_CONNECT_REFUSED_CODE, LINK_FLOW_COOKIE } from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import * as schema from "./schema";
import { createSocialLinkingHooks } from "./social-account-linking";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const BASE = "https://checkstack.example";
const SECRET = "it-secret-it-secret-it-secret-it-secret";

/** Where a Connect sends the browser back: the sign-in methods settings. */
const PROFILE_URL = `${BASE}${resolveRoute(authRoutes.routes.profileSection, {
  section: "sign-in-methods",
})}`;
const ERROR_URL = `${BASE}${resolveRoute(authRoutes.routes.error)}`;

const silentLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as never;

/** No shared auth cache in these tests: nothing to mark. */
const noRevokedSessions = async (): Promise<void> => {};

type Db = TestDb<typeof schema>["db"];

/** The GitHub identity the mocked provider asserts for the next callback. */
const githubIdentity = {
  accountId: "gh-user-1",
  name: "GitHub User",
  email: "github@example.com",
  emailVerified: true,
};

function buildAuth(db: Db) {
  const hooks = createSocialLinkingHooks({
    db,
    logger: silentLogger,
    baseUrl: BASE,
    mayAddPassword: async () => true,
    onSessionsRevoked: noRevokedSessions,
  });
  return betterAuth({
    secret: SECRET,
    baseURL: BASE,
    basePath: "/api/auth",
    database: drizzleAdapter(db, { provider: "pg", schema: { ...schema } }),
    emailAndPassword: { enabled: true },
    rateLimit: { enabled: false },
    trustedOrigins: [BASE],
    socialProviders: {
      github: {
        clientId: "gh-client-id",
        clientSecret: "gh-client-secret",
      },
    },
    account: {
      accountLinking: {
        enabled: true,
        requireLocalEmailVerified: false,
        allowDifferentEmails: true,
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const { id } = hooks.onUserCreate({ user, context: ctx });
            return { data: { ...user, id } };
          },
        },
      },
      account: {
        create: {
          before: async (account, ctx) => {
            await hooks.onAccountCreate({ account, context: ctx });
            return { data: account };
          },
        },
      },
      session: {
        create: {
          after: async (session) => {
            await hooks.onSessionCreated({ userId: session.userId });
          },
        },
      },
    },
  });
}

/** A minimal cookie jar: absorbs Set-Cookie, replays them as one header. */
function cookieJar() {
  const jar = new Map<string, string>();
  return {
    absorb(response: Response) {
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(";")[0];
        const eq = pair.indexOf("=");
        if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
    },
    header(): string {
      return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    },
  };
}

describe.skipIf(!isIntegrationEnabled())(
  "GitHub OAuth callback round trip (real Postgres + better-auth)",
  () => {
    let testDb: TestDb<typeof schema>;
    let db: Db;
    let auth: ReturnType<typeof buildAuth>;

    const realFetch = globalThis.fetch;
    /** What the mocked GitHub token endpoint answers with. */
    let tokenResponse: { status: number; body: Record<string, unknown> };

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      db = testDb.db;
      auth = buildAuth(db);
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    beforeEach(async () => {
      await testDb.pool.query(
        `TRUNCATE "user", account, session, personal_access_token, auth_account_link_requests, auth_account_link_intents, auth_account_link_flows, auth_identity_audit_events, verification CASCADE`,
      );
      tokenResponse = {
        status: 200,
        body: {
          access_token: "gho_mocked",
          token_type: "bearer",
          scope: "read:user,user:email",
        },
      };
      // better-auth's server-side OAuth fetches read globalThis.fetch at call
      // time. Intercept ONLY the two GitHub hosts and refuse anything else, so
      // a forgotten mock fails loudly instead of hitting the network.
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        if (url.includes("github.com/login/oauth/access_token")) {
          return new Response(JSON.stringify(tokenResponse.body), {
            status: tokenResponse.status,
            headers: { "content-type": "application/json" },
          });
        }
        // The provider's default getUserInfo reads these two endpoints.
        if (url.includes("api.github.com/user/emails")) {
          return Response.json([
            {
              email: githubIdentity.email,
              primary: true,
              verified: githubIdentity.emailVerified,
            },
          ]);
        }
        if (url.includes("api.github.com/user")) {
          return Response.json({
            id: githubIdentity.accountId,
            login: githubIdentity.name,
            name: githubIdentity.name,
            email: githubIdentity.email,
            avatar_url: "https://avatars.example/u",
          });
        }
        throw new Error(`unexpected network call in test: ${url}`);
      }) as typeof fetch;
    });

    afterEach(() => {
      globalThis.fetch = realFetch;
    });

    const url = (path: string) => `${BASE}/api/auth${path}`;

    const post = async (
      path: string,
      body: Record<string, unknown>,
      jar: ReturnType<typeof cookieJar>,
    ): Promise<Response> => {
      const response = await auth.handler(
        new Request(url(path), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: BASE,
            cookie: jar.header(),
          },
          body: JSON.stringify(body),
        }),
      );
      jar.absorb(response);
      return response;
    };

    /** Sign up a password user and return its id plus the session cookie jar. */
    const signUp = async ({
      email,
    }: {
      email: string;
    }): Promise<{ userId: string; jar: ReturnType<typeof cookieJar> }> => {
      const jar = cookieJar();
      const response = await post(
        "/sign-up/email",
        { email, password: "correct horse battery", name: email },
        jar,
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as { user: { id: string } };
      return { userId: body.user.id, jar };
    };

    /** Run the provider redirect step and return the state from its URL. */
    const startOAuth = async ({
      path,
      jar,
      callbackURL = PROFILE_URL,
      errorCallbackURL = ERROR_URL,
    }: {
      path: "/link-social" | "/sign-in/social";
      jar: ReturnType<typeof cookieJar>;
      callbackURL?: string;
      errorCallbackURL?: string;
    }): Promise<string> => {
      const response = await post(
        path,
        { provider: "github", callbackURL, errorCallbackURL },
        jar,
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as { url: string; redirect: boolean };
      expect(body.redirect).toBe(true);
      // The browser would be sent to github.com; the state is what it carries.
      const authorize = new URL(body.url);
      expect(authorize.origin).toBe("https://github.com");
      const state = authorize.searchParams.get("state");
      expect(state).toBeTruthy();
      return state ?? "";
    };

    /** The provider redirects back with a code; the callback must answer. */
    const callback = async ({
      state,
      jar,
      code = "the-code",
    }: {
      state: string;
      jar: ReturnType<typeof cookieJar>;
      code?: string;
    }): Promise<Response> => {
      const response = await auth.handler(
        new Request(
          `${url("/callback/github")}?code=${encodeURIComponent(
            code,
          )}&state=${encodeURIComponent(state)}`,
          { headers: { cookie: jar.header() } },
        ),
      );
      jar.absorb(response);
      return response;
    };

    const accountsOf = async (userId: string): Promise<string[]> =>
      (
        await db
          .select({ providerId: schema.account.providerId })
          .from(schema.account)
          .where(eq(schema.account.userId, userId))
      ).map((row) => row.providerId);

    it("Connect: linkSocial round trip links GitHub and redirects to the settings URL", async () => {
      const { userId, jar } = await signUp({ email: "connect@example.com" });
      expect(await accountsOf(userId)).toEqual(["credential"]);

      // 1. Start the Connect (the browser hits /link-social with its session).
      const state = await startOAuth({ path: "/link-social", jar });

      // 2. The provider redirects back with a code.
      const response = await callback({ state, jar });

      // 3. Account linked and the browser sent to the page it asked for.
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(PROFILE_URL);
      expect(await accountsOf(userId)).toEqual(["credential", "github"]);
    });

    it("Connect from an account on its admin-set password redirects to the error page with a code", async () => {
      const { userId, jar } = await signUp({ email: "bootstrap@example.com" });
      // The administrator set this password: a session may be whoever knew it.
      await db
        .update(schema.user)
        .set({ adminSetPassword: true })
        .where(eq(schema.user.id, userId));

      // 1. The browser starts the Connect (linkSocial mints the signed state).
      const state = await startOAuth({ path: "/link-social", jar });

      // 2. The provider redirects back with a code.
      const response = await callback({ state, jar });

      // 3. The refusal is a redirect the frontend renders, NOT a raw 403 JSON
      //    body: a body `code` makes the callback map the APIError.
      expect(response.status).toBe(302);
      const location = response.headers.get("location") ?? "";
      expect(location).toStartWith(ERROR_URL);
      expect(new URL(location).searchParams.get("error")).toBe(
        BOOTSTRAP_CONNECT_REFUSED_CODE,
      );
      expect(new URL(location).searchParams.get("error_description")).toBeTruthy();

      // Nothing was linked: the identity did not attach.
      expect(await accountsOf(userId)).toEqual(["credential"]);
    });

    it("implicit email match: the FOUND redirect is followed, not treated as a failure", async () => {
      // An existing Checkstack user the GitHub identity's email collides with.
      const { userId } = await signUp({ email: githubIdentity.email });
      expect(await accountsOf(userId)).toEqual(["credential"]);

      const jar = cookieJar();
      // 1. A plain sign-in (no link intent) starts the OAuth flow.
      const state = await startOAuth({ path: "/sign-in/social", jar });

      // 2. The callback throws better-auth's APIError FOUND (302 + headers).
      const response = await callback({ state, jar });

      // It is a redirect to the waiting page, carrying the link-flow cookie,
      // NOT an error page and NOT a JSON failure.
      expect(response.status).toBe(302);
      const location = response.headers.get("location") ?? "";
      expect(location).toStartWith(ERROR_URL);
      expect(new URL(location).searchParams.get("error")).toBe(
        "link_request_pending",
      );
      const flowCookie = response.headers
        .getSetCookie()
        .find((cookie) => cookie.startsWith(`${LINK_FLOW_COOKIE}=`));
      expect(flowCookie).toBeDefined();
      expect(flowCookie).toContain("HttpOnly");
      expect(flowCookie).toContain("Path=/api/auth");

      // The attacker's browser is not signed in: no session cookie is minted.
      expect(
        response.headers
          .getSetCookie()
          .some((cookie) => cookie.includes("session_token=") && !cookie.includes("session_token=;")),
      ).toBe(false);

      // Nothing was linked, and a pending request was recorded for the owner.
      expect(await accountsOf(userId)).toEqual(["credential"]);
      const requests = await db
        .select({ status: schema.accountLinkRequest.status })
        .from(schema.accountLinkRequest)
        .where(
          and(
            eq(schema.accountLinkRequest.providerId, "github"),
            eq(schema.accountLinkRequest.accountId, githubIdentity.accountId),
          ),
        );
      expect(requests).toEqual([{ status: "pending" }]);
    });

    it("a rejected code surfaces readable on the error page, not as a silent success", async () => {
      const { userId, jar } = await signUp({ email: "rejected@example.com" });
      const state = await startOAuth({ path: "/link-social", jar });

      // GitHub refuses the exchange (e.g. an expired or reused code).
      tokenResponse = {
        status: 200,
        body: {
          error: "bad_verification_code",
          error_description: "The code passed is incorrect or expired.",
        },
      };

      const response = await callback({ state, jar });

      expect(response.status).toBe(302);
      const location = response.headers.get("location") ?? "";
      expect(location).toStartWith(ERROR_URL);
      // A machine-readable code the error page maps to a human message.
      expect(new URL(location).searchParams.get("error")).toBe("invalid_code");
      // The failure did not link anything.
      expect(await accountsOf(userId)).toEqual(["credential"]);
    });
  },
);
