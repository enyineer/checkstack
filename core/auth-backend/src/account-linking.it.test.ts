/**
 * Account linking against REAL Postgres (the plugin's migrations) and a REAL
 * better-auth instance with our hooks.
 *
 * Pins the security property: an identity provider asserting a victim's
 * email never gets the victim's account, on the LDAP/SAML path
 * (`applyExternalLogin`) AND on better-auth's OAuth path (GitHub: the
 * implicit link inside `handleOAuthUserInfo`). Also covers Connect (link
 * intent), admin approval, admin invites, email verification and audit.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { and, eq } from "drizzle-orm";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthEndpoint } from "better-auth/api";
import { handleOAuthUserInfo } from "better-auth/oauth2";
import type { BetterAuthPlugin } from "better-auth/types";
import { z } from "zod";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import {
  LINK_FLOW_COOKIE,
  LINK_REQUEST_PENDING_CODE,
} from "@checkstack/auth-common";
import * as schema from "./schema";
import {
  applyExternalLogin,
  createLinkIntent,
  decideLinkRequests,
  listIdentityAuditEvents,
  listLinkRequests,
  markEmailsVerified,
} from "./account-linking-store";
import { createSocialLinkingHooks } from "./social-account-linking";
import { enablePasswordLogin, runBreakGlass } from "./cli/break-glass";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const silentLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as never;

type Db = TestDb<typeof schema>["db"];

async function insertUser({
  db,
  email,
  invitedPending = false,
  emailVerified = false,
  withPassword = true,
}: {
  db: Db;
  email: string;
  invitedPending?: boolean;
  emailVerified?: boolean;
  withPassword?: boolean;
}): Promise<string> {
  const id = crypto.randomUUID();
  const now = new Date();
  await db.insert(schema.user).values({
    id,
    email,
    name: email,
    emailVerified,
    invitedPending,
    createdAt: now,
    updatedAt: now,
  });
  if (withPassword) {
    await db.insert(schema.account).values({
      id: crypto.randomUUID(),
      accountId: id,
      providerId: "credential",
      userId: id,
      password: "x",
      createdAt: now,
      updatedAt: now,
    });
  }
  return id;
}

async function insertSession({
  db,
  userId,
}: {
  db: Db;
  userId: string;
}): Promise<string> {
  const id = crypto.randomUUID();
  const now = new Date();
  await db.insert(schema.session).values({
    id,
    userId,
    token: crypto.randomUUID(),
    expiresAt: new Date(now.getTime() + 3_600_000),
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

async function accountsOf({
  db,
  userId,
}: {
  db: Db;
  userId: string;
}): Promise<string[]> {
  const rows = await db
    .select({ providerId: schema.account.providerId })
    .from(schema.account)
    .where(eq(schema.account.userId, userId));
  return rows.map((r) => r.providerId).toSorted();
}

const login = ({
  db,
  email,
  accountId,
  providerId = "saml",
  linkIntentToken,
  emailIsPlaceholder = false,
}: {
  db: Db;
  email: string;
  accountId: string;
  providerId?: string;
  linkIntentToken?: string;
  emailIsPlaceholder?: boolean;
}) =>
  applyExternalLogin({
    db,
    providerId,
    accountId,
    email,
    name: "Directory name",
    password: undefined,
    issuer: undefined,
    linkIntentToken,
    emailIsPlaceholder,
    isRegistrationAllowed: async () => true,
  });

/**
 * A better-auth instance with OUR hooks and a test-only endpoint that runs
 * better-auth's real OAuth user-info handling (the code behind the GitHub
 * callback) inside a genuine endpoint context.
 */
function buildAuth(db: Db) {
  const hooks = createSocialLinkingHooks({
    db,
    logger: silentLogger,
    baseUrl: "https://checkstack.example",
    readLinkUserId: async () => undefined,
  });
  const oauthHarness = {
    id: "it-oauth-harness",
    endpoints: {
      fakeOAuthLogin: createAuthEndpoint(
        "/it/fake-oauth-login",
        {
          method: "POST",
          body: z.object({
            accountId: z.string(),
            email: z.string(),
            emailVerified: z.boolean(),
          }),
        },
        async (ctx) => {
          const result = await handleOAuthUserInfo(ctx, {
            userInfo: {
              id: ctx.body.accountId,
              email: ctx.body.email,
              name: "GitHub user",
              emailVerified: ctx.body.emailVerified,
            },
            account: { providerId: "github", accountId: ctx.body.accountId },
            callbackURL: "/",
          });
          return ctx.json({
            error: result.error,
            userId: result.data?.user.id ?? null,
          });
        },
      ),
    },
  };
  return betterAuth({
    secret: "it-secret-it-secret-it-secret-it-secret",
    baseURL: "http://localhost:3000",
    basePath: "/api/auth",
    database: drizzleAdapter(db, { provider: "pg", schema: { ...schema } }),
    emailAndPassword: { enabled: true },
    rateLimit: { enabled: false },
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
    plugins: [oauthHarness] as BetterAuthPlugin[],
  });
}

describe.skipIf(!isIntegrationEnabled())(
  "account linking (real Postgres + better-auth)",
  () => {
    let testDb: TestDb<typeof schema>;
    let db: Db;
    let auth: ReturnType<typeof buildAuth>;

    const fakeOAuthLogin = async (body: {
      accountId: string;
      email: string;
      emailVerified: boolean;
    }): Promise<{
      status: number;
      json: Record<string, unknown>;
      headers: Headers;
    }> => {
      const response = await auth.handler(
        new Request("http://localhost:3000/api/auth/it/fake-oauth-login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
      return {
        status: response.status,
        json:
          response.status === 302
            ? {}
            : ((await response.json()) as Record<string, unknown>),
        headers: response.headers,
      };
    };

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
        `TRUNCATE "user", account, session, auth_account_link_requests, auth_account_link_intents, auth_identity_audit_events CASCADE`,
      );
    });

    describe("LDAP / SAML path", () => {
      it("HIJACK: a malicious IdP asserting the victim's email gets a link request, never the account", async () => {
        const victim = await insertUser({ db, email: "victim@example.com" });

        const outcome = await login({
          db,
          email: "victim@example.com",
          accountId: "attacker-nameid",
        });

        expect(outcome.kind).toBe("link-request");
        expect(await accountsOf({ db, userId: victim })).toEqual([
          "credential",
        ]);
        const [request] = await listLinkRequests({
          db,
          status: "pending",
          limit: 10,
        });
        expect(request).toMatchObject({
          providerId: "saml",
          accountId: "attacker-nameid",
          targetUserId: victim,
          status: "pending",
        });

        // A repeat attempt refreshes the same request (no duplicates).
        await login({ db, email: "victim@example.com", accountId: "attacker-nameid" });
        expect(await listLinkRequests({ db, status: undefined, limit: 10 })).toHaveLength(1);
      });

      it("matches the email case-insensitively (no bypass by changing case)", async () => {
        await insertUser({ db, email: "victim@example.com" });
        const outcome = await login({
          db,
          email: "VICTIM@Example.com",
          accountId: "attacker",
        });
        expect(outcome.kind).toBe("link-request");
      });

      it("admin approval links the identity; the next sign-in goes straight in and is audited", async () => {
        const user = await insertUser({ db, email: "jane@example.com" });
        await login({ db, email: "jane@example.com", accountId: "jane" });
        const [request] = await listLinkRequests({ db, status: "pending", limit: 10 });

        const results = await decideLinkRequests({
          db,
          ids: [request.id],
          decision: "approve",
          actorId: "admin-1",
        });
        expect(results).toEqual([{ id: request.id, outcome: "approved" }]);
        expect(await accountsOf({ db, userId: user })).toEqual([
          "credential",
          "saml",
        ]);

        const next = await login({ db, email: "jane@example.com", accountId: "jane" });
        expect(next).toEqual({
          kind: "signed-in",
          userId: user,
          created: false,
          linked: false,
        });

        const events = await listIdentityAuditEvents({ db, limit: 10 });
        expect(events.map((e) => e.action)).toContain("link-request-approved");
        expect(events[0]).toMatchObject({ actorId: "admin-1", targetUserId: user });

        // Deciding again is reported, not applied twice.
        expect(
          await decideLinkRequests({
            db,
            ids: [request.id],
            decision: "deny",
            actorId: "admin-1",
          }),
        ).toEqual([{ id: request.id, outcome: "not-pending" }]);
      });

      it("a denied identity stays denied on retry", async () => {
        await insertUser({ db, email: "jane@example.com" });
        await login({ db, email: "jane@example.com", accountId: "mallory" });
        const [request] = await listLinkRequests({ db, status: "pending", limit: 10 });
        await decideLinkRequests({
          db,
          ids: [request.id],
          decision: "deny",
          actorId: "admin-1",
        });
        const retry = await login({ db, email: "jane@example.com", accountId: "mallory" });
        expect(retry).toMatchObject({ kind: "link-request", status: "denied" });
      });

      it("an admin-invited user who never signed in links on first sign-in, once", async () => {
        const invited = await insertUser({
          db,
          email: "new@example.com",
          invitedPending: true,
        });
        const first = await login({ db, email: "new@example.com", accountId: "new" });
        expect(first).toMatchObject({ kind: "signed-in", userId: invited, linked: true });

        // The invite is spent: another unknown identity asserting the same
        // email now needs approval.
        const second = await login({ db, email: "new@example.com", accountId: "other" });
        expect(second.kind).toBe("link-request");
      });

      it("Connect: a session-bound intent links the identity to its minter, exactly once", async () => {
        const me = await insertUser({ db, email: "me@example.com" });
        const sessionId = await insertSession({ db, userId: me });
        const { token } = await createLinkIntent({
          db,
          userId: me,
          sessionId,
          providerId: "saml",
        });

        // The IdP asserts a different email: irrelevant, the intent decides.
        const outcome = await login({
          db,
          email: "me.corp@example.org",
          accountId: "me-nameid",
          linkIntentToken: token,
        });
        expect(outcome).toMatchObject({ kind: "signed-in", userId: me, linked: true });
        expect(await accountsOf({ db, userId: me })).toEqual(["credential", "saml"]);

        const replay = await login({
          db,
          email: "me.corp@example.org",
          accountId: "someone-else",
          linkIntentToken: token,
        });
        expect(replay).toEqual({ kind: "refused", reason: "intent-invalid" });
      });

      it("Connect fails when the minting session is gone or the provider differs", async () => {
        const me = await insertUser({ db, email: "me@example.com" });
        const sessionId = await insertSession({ db, userId: me });
        const wrongProvider = await createLinkIntent({
          db,
          userId: me,
          sessionId,
          providerId: "ldap",
        });
        expect(
          await login({
            db,
            email: "me@example.com",
            accountId: "x",
            linkIntentToken: wrongProvider.token,
          }),
        ).toEqual({ kind: "refused", reason: "intent-invalid" });

        const { token } = await createLinkIntent({
          db,
          userId: me,
          sessionId,
          providerId: "saml",
        });
        await db.delete(schema.session).where(eq(schema.session.id, sessionId));
        expect(
          await login({ db, email: "me@example.com", accountId: "x", linkIntentToken: token }),
        ).toEqual({ kind: "refused", reason: "intent-invalid" });
      });

      it("Connect refuses an identity that already belongs to another user", async () => {
        const other = await insertUser({ db, email: "other@example.com" });
        await login({ db, email: "other@example.com", accountId: "shared", providerId: "ldap" });
        const [request] = await listLinkRequests({ db, status: "pending", limit: 10 });
        await decideLinkRequests({ db, ids: [request.id], decision: "approve", actorId: "a" });
        expect(await accountsOf({ db, userId: other })).toContain("ldap");

        const me = await insertUser({ db, email: "me@example.com" });
        const sessionId = await insertSession({ db, userId: me });
        const { token } = await createLinkIntent({ db, userId: me, sessionId, providerId: "ldap" });
        expect(
          await login({
            db,
            email: "me@example.com",
            accountId: "shared",
            providerId: "ldap",
            linkIntentToken: token,
          }),
        ).toEqual({ kind: "refused", reason: "identity-owned-by-other-user" });
      });

      it("marks the email verified when the IdP asserts exactly the stored address", async () => {
        const created = await login({ db, email: "fresh@example.com", accountId: "fresh" });
        expect(created).toMatchObject({ kind: "signed-in", created: true });
        if (created.kind !== "signed-in") throw new Error("unreachable");
        const [row] = await db
          .select({ emailVerified: schema.user.emailVerified })
          .from(schema.user)
          .where(eq(schema.user.id, created.userId));
        expect(row.emailVerified).toBe(true);
      });

      it("never verifies an LDAP placeholder or a self-edited address", async () => {
        const placeholder = await login({
          db,
          email: "jdoe@ldap.local",
          accountId: "jdoe",
          providerId: "ldap",
          emailIsPlaceholder: true,
        });
        if (placeholder.kind !== "signed-in") throw new Error("unexpected");
        // The user edited their address after the first sign-in.
        await db
          .update(schema.user)
          .set({ email: "self-chosen@example.org", emailVerified: false })
          .where(eq(schema.user.id, placeholder.userId));
        await login({ db, email: "jdoe@corp.example.com", accountId: "jdoe", providerId: "ldap" });

        const [row] = await db
          .select({ emailVerified: schema.user.emailVerified })
          .from(schema.user)
          .where(eq(schema.user.id, placeholder.userId));
        expect(row.emailVerified).toBe(false);
      });
    });

    describe("admin: mark email verified", () => {
      it("verifies, skips placeholders and reports per user, audited", async () => {
        const a = await insertUser({ db, email: "a@example.com" });
        const b = await insertUser({ db, email: "b@ldap.local" });
        const c = await insertUser({ db, email: "c@example.com", emailVerified: true });
        const results = await markEmailsVerified({
          db,
          userIds: [a, b, c, "missing"],
          actorId: "admin-1",
        });
        expect(results).toEqual([
          { userId: a, outcome: "verified" },
          { userId: b, outcome: "placeholder" },
          { userId: c, outcome: "already-verified" },
          { userId: "missing", outcome: "not-found" },
        ]);
        const events = await listIdentityAuditEvents({ db, limit: 10 });
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
          action: "email-marked-verified",
          targetUserId: a,
          actorId: "admin-1",
        });
      });
    });

    describe("break-glass CLI", () => {
      it("re-enables password login in the platform config and audits it", async () => {
        await testDb.pool.query(
          `CREATE TABLE IF NOT EXISTS plugin_configs (
             plugin_id text NOT NULL, config_id text NOT NULL,
             data jsonb NOT NULL, updated_at timestamp NOT NULL DEFAULT now(),
             PRIMARY KEY (plugin_id, config_id))`,
        );
        await testDb.pool.query(
          `INSERT INTO plugin_configs (plugin_id, config_id, data)
           VALUES ('auth', 'credential.meta', '{"version":1,"pluginId":"auth","data":{"enabled":false}}')`,
        );
        await enablePasswordLogin({
          pool: testDb.pool,
          db,
          configTable: "plugin_configs",
        });
        const { rows } = await testDb.pool.query(
          `SELECT data FROM plugin_configs WHERE plugin_id = 'auth' AND config_id = 'credential.meta'`,
        );
        expect(rows[0].data).toEqual({
          version: 1,
          pluginId: "auth",
          data: { enabled: true },
        });
        const [event] = await listIdentityAuditEvents({ db, limit: 1 });
        expect(event).toMatchObject({
          action: "password-login-re-enabled",
          actorId: "cli",
        });
      });

      it("approves a link request as actor cli", async () => {
        const admin = await insertUser({ db, email: "admin@example.com" });
        await login({ db, email: "admin@example.com", accountId: "admin-sso" });
        const [request] = await listLinkRequests({ db, status: "pending", limit: 10 });
        const lines: string[] = [];
        const ok = await runBreakGlass({
          command: { command: "approve-link", requestId: request.id },
          pool: testDb.pool,
          db,
          print: (line) => lines.push(line),
        });
        expect(ok).toBe(true);
        expect(lines[0]).toContain("approved");
        expect(await accountsOf({ db, userId: admin })).toEqual([
          "credential",
          "saml",
        ]);
        const [event] = await listIdentityAuditEvents({ db, limit: 1 });
        expect(event).toMatchObject({
          action: "link-request-approved",
          actorId: "cli",
        });
      });
    });

    describe("better-auth OAuth path (GitHub)", () => {
      it("HIJACK: a GitHub account asserting a victim's verified email never links; a link request is written", async () => {
        const victim = await insertUser({
          db,
          email: "victim@example.com",
          emailVerified: true,
        });
        const response = await fakeOAuthLogin({
          accountId: "gh-attacker",
          email: "victim@example.com",
          emailVerified: true,
        });
        // The waiting page, with the link-flow cookie for THIS browser only.
        expect(response.status).toBe(302);
        expect(response.headers.get("location")).toBe(
          `https://checkstack.example/auth/error?error=${LINK_REQUEST_PENDING_CODE}`,
        );
        const [flowCookie] = response.headers.getSetCookie();
        expect(flowCookie).toStartWith(`${LINK_FLOW_COOKIE}=`);
        expect(flowCookie).toContain("HttpOnly");
        expect(flowCookie).toContain("Secure");
        expect(flowCookie).toContain("Path=/api/auth");

        expect(await accountsOf({ db, userId: victim })).toEqual(["credential"]);
        const sessions = await db
          .select()
          .from(schema.session)
          .where(eq(schema.session.userId, victim));
        expect(sessions).toHaveLength(0);
        const [request] = await listLinkRequests({ db, status: "pending", limit: 10 });
        expect(request).toMatchObject({
          providerId: "github",
          accountId: "gh-attacker",
          targetUserId: victim,
        });
      });

      it("after approval the GitHub identity signs in to the approved user", async () => {
        const user = await insertUser({ db, email: "dev@example.com" });
        await fakeOAuthLogin({
          accountId: "gh-dev",
          email: "dev@example.com",
          emailVerified: true,
        });
        const [request] = await listLinkRequests({ db, status: "pending", limit: 10 });
        await decideLinkRequests({ db, ids: [request.id], decision: "approve", actorId: "a" });

        const response = await fakeOAuthLogin({
          accountId: "gh-dev",
          email: "dev@example.com",
          emailVerified: true,
        });
        expect(response.json).toMatchObject({ error: null, userId: user });
      });

      it("a brand-new GitHub user is created normally", async () => {
        const response = await fakeOAuthLogin({
          accountId: "gh-new",
          email: "new-gh@example.com",
          emailVerified: true,
        });
        expect(response.json.error).toBeNull();
        const userId = response.json.userId as string;
        expect(await accountsOf({ db, userId })).toEqual(["github"]);
      });

      it("an admin-invited user links on first GitHub sign-in and the invite is spent", async () => {
        const invited = await insertUser({
          db,
          email: "invitee@example.com",
          emailVerified: true,
          invitedPending: true,
        });
        const response = await fakeOAuthLogin({
          accountId: "gh-invitee",
          email: "invitee@example.com",
          emailVerified: true,
        });
        expect(response.json).toMatchObject({ error: null, userId: invited });
        const [row] = await db
          .select({ invitedPending: schema.user.invitedPending })
          .from(schema.user)
          .where(and(eq(schema.user.id, invited)));
        expect(row.invitedPending).toBe(false);
      });
    });
  },
);
