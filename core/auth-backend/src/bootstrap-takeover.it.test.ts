/**
 * Security re-check M4 against REAL Postgres: a password an administrator set
 * (`createCredentialUser`) can never become the real person's authority.
 *
 * The account stays in the bootstrap state (`user.admin_set_password`) until
 * the real person takes it over: an invite's auto-link, an approved link
 * request, or directory role sync adding roles. The takeover revokes EVERY
 * credential the account had (password, other sign-in methods, sessions,
 * personal access tokens, OAuth grants, owned OAuth clients). A password the
 * bootstrap session changed does not end the state, and a bootstrap session
 * cannot Connect another sign-in method. Migration 0021 backfills the state
 * for invites created before it.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import {
  allowAnyLinkTarget,
  applyExternalLogin,
  bindLinkIntent,
  createLinkIntent,
  decideLinkRequests,
  hasAdminSetPassword,
  listIdentityAuditEvents,
  listLinkRequests,
  takeOverBootstrapAccount,
} from "./account-linking-store";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

type Db = TestDb<typeof schema>["db"];

/** An admin-created user (`createCredentialUser`), optionally never signed in. */
async function insertBootstrapUser({
  db,
  email,
  invitedPending,
}: {
  db: Db;
  email: string;
  invitedPending: boolean;
}): Promise<string> {
  const id = crypto.randomUUID();
  const now = new Date();
  await db.insert(schema.user).values({
    id,
    email,
    name: email,
    emailVerified: true,
    invitedPending,
    adminSetPassword: true,
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(schema.account).values({
    id: crypto.randomUUID(),
    accountId: id,
    providerId: "credential",
    userId: id,
    password: "admin-chosen-hash",
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

/**
 * What whoever knew the bootstrap password does: sign in, change the
 * password, mint a personal access token, authorize an OAuth (MCP) client and
 * register one of their own.
 */
async function actAsBootstrapHolder({
  db,
  userId,
}: {
  db: Db;
  userId: string;
}): Promise<{ sessionId: string; patId: string; ownedClientId: string }> {
  const now = new Date();
  const later = new Date(now.getTime() + 3_600_000);
  const sessionId = crypto.randomUUID();
  await db.insert(schema.session).values({
    id: sessionId,
    userId,
    token: crypto.randomUUID(),
    expiresAt: later,
    createdAt: now,
    updatedAt: now,
  });
  // A password changed from that session: a fresh hash.
  await db
    .update(schema.account)
    .set({ password: "changed-by-holder-hash" })
    .where(eq(schema.account.userId, userId));
  const patId = crypto.randomUUID();
  await db.insert(schema.personalAccessToken).values({
    id: patId,
    userId,
    name: "holder token",
    prefix: "cs_pat_x",
    tokenHash: crypto.randomUUID(),
    createdAt: now,
    expiresAt: later,
  });
  const sharedClientId = `client-${crypto.randomUUID()}`;
  const ownedClientId = `owned-${crypto.randomUUID()}`;
  await db.insert(schema.oauthClient).values([
    { id: crypto.randomUUID(), clientId: sharedClientId, redirectUris: ["https://x"] },
    {
      id: crypto.randomUUID(),
      clientId: ownedClientId,
      redirectUris: ["https://y"],
      userId,
    },
  ]);
  await db.insert(schema.oauthConsent).values({
    id: crypto.randomUUID(),
    clientId: sharedClientId,
    userId,
    scopes: ["openid"],
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(schema.oauthAccessToken).values({
    id: crypto.randomUUID(),
    token: crypto.randomUUID(),
    clientId: sharedClientId,
    userId,
    expiresAt: later,
    createdAt: now,
    scopes: ["openid", "offline_access"],
  });
  return { sessionId, patId, ownedClientId };
}

async function credentialsLeft({
  db,
  userId,
  ownedClientId,
}: {
  db: Db;
  userId: string;
  ownedClientId: string;
}) {
  const accounts = await db
    .select({ providerId: schema.account.providerId })
    .from(schema.account)
    .where(eq(schema.account.userId, userId));
  const sessions = await db
    .select({ id: schema.session.id })
    .from(schema.session)
    .where(eq(schema.session.userId, userId));
  const tokens = await db
    .select({ revokedAt: schema.personalAccessToken.revokedAt })
    .from(schema.personalAccessToken)
    .where(eq(schema.personalAccessToken.userId, userId));
  const access = await db
    .select({ id: schema.oauthAccessToken.id })
    .from(schema.oauthAccessToken)
    .where(eq(schema.oauthAccessToken.userId, userId));
  const consents = await db
    .select({ id: schema.oauthConsent.id })
    .from(schema.oauthConsent)
    .where(eq(schema.oauthConsent.userId, userId));
  const [owned] = await db
    .select({ disabled: schema.oauthClient.disabled })
    .from(schema.oauthClient)
    .where(eq(schema.oauthClient.clientId, ownedClientId));
  return {
    signInMethods: accounts.map((a) => a.providerId).toSorted(),
    sessions: sessions.length,
    activeTokens: tokens.filter((t) => t.revokedAt === null).length,
    oauthAccessTokens: access.length,
    oauthConsents: consents.length,
    ownedClientDisabled: owned?.disabled ?? null,
  };
}

const ssoLogin = ({
  db,
  email,
  accountId,
  linkIntent,
}: {
  db: Db;
  email: string;
  accountId: string;
  linkIntent?: { token: string; binding: string };
}) =>
  applyExternalLogin({
    db,
    providerId: "saml",
    accountId,
    email,
    name: "Directory name",
    password: undefined,
    issuer: undefined,
    linkIntent,
    emailIsPlaceholder: false,
    isRegistrationAllowed: async () => true,
  });

const EVERYTHING_REVOKED = {
  signInMethods: ["saml"],
  sessions: 0,
  activeTokens: 0,
  oauthAccessTokens: 0,
  oauthConsents: 0,
  ownedClientDisabled: true,
};

describe.skipIf(!isIntegrationEnabled())(
  "bootstrap (administrator-set) passwords never become the real person's authority (real Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    let db: Db;

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      db = testDb.db;
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    beforeEach(async () => {
      await testDb.pool.query(
        `TRUNCATE "user", account, session, personal_access_token, oauth_client, oauth_consent, oauth_access_token, oauth_refresh_token, auth_account_link_requests, auth_account_link_intents, auth_identity_audit_events CASCADE`,
      );
    });

    it("an invite's SSO auto-link revokes the password, sessions, tokens, grants and owned clients", async () => {
      // invitedPending stays true here: the holder's session is inserted
      // directly (the session hook that clears it is not part of this test).
      const cto = await insertBootstrapUser({
        db,
        email: "cto@example.com",
        invitedPending: true,
      });
      const { ownedClientId } = await actAsBootstrapHolder({ db, userId: cto });

      const outcome = await ssoLogin({ db, email: "cto@example.com", accountId: "cto" });
      expect(outcome).toMatchObject({ kind: "signed-in", userId: cto, linked: true });
      expect(await credentialsLeft({ db, userId: cto, ownedClientId })).toEqual(
        EVERYTHING_REVOKED,
      );
      expect(await hasAdminSetPassword({ runner: db, userId: cto })).toBe(false);
      const [event] = (await listIdentityAuditEvents({ db, limit: 20 })).filter(
        (e) => e.action === "admin-set-password-removed",
      );
      expect(event?.details).toMatchObject({
        reason: "external-identity-linked",
        removedSignInMethods: ["credential"],
        endedSessions: 1,
        revokedPersonalAccessTokens: 1,
        revokedOAuthClients: 1,
        disabledOwnedOAuthClients: 1,
      });
    });

    it("a password the bootstrap holder changed is still removed when an approved link takes over", async () => {
      // The holder signed in first, so the invite no longer auto-links: the
      // real person's SSO sign-in becomes a link request.
      const cto = await insertBootstrapUser({
        db,
        email: "cto2@example.com",
        invitedPending: false,
      });
      const { sessionId, ownedClientId } = await actAsBootstrapHolder({
        db,
        userId: cto,
      });
      const requested = await ssoLogin({
        db,
        email: "cto2@example.com",
        accountId: "cto2",
      });
      expect(requested.kind).toBe("link-request");
      const [request] = await listLinkRequests({ db, status: "pending", limit: 10 });

      const revoked: string[] = [];
      const results = await decideLinkRequests({
        db,
        ids: [request.id],
        decision: "approve",
        actorId: "admin-1",
        mayApproveForTarget: allowAnyLinkTarget,
        onSessionsRevoked: async (ids) => {
          revoked.push(...ids);
        },
      });
      expect(results).toEqual([{ id: request.id, outcome: "approved" }]);
      expect(revoked).toEqual([sessionId]);
      expect(await credentialsLeft({ db, userId: cto, ownedClientId })).toEqual(
        EVERYTHING_REVOKED,
      );
      expect(await hasAdminSetPassword({ runner: db, userId: cto })).toBe(false);
    });

    it("a bootstrap session cannot Connect another sign-in method", async () => {
      const holder = await insertBootstrapUser({
        db,
        email: "holder@example.com",
        invitedPending: false,
      });
      const { sessionId } = await actAsBootstrapHolder({ db, userId: holder });
      const { token } = await createLinkIntent({
        db,
        userId: holder,
        sessionId,
        providerId: "saml",
      });
      const bound = await bindLinkIntent({
        runner: db,
        token,
        providerId: "saml",
        requestSessionId: sessionId,
      });
      if (bound.kind !== "bound") throw new Error("binding refused");
      const outcome = await ssoLogin({
        db,
        email: "someone-else@example.com",
        accountId: "holders-own-identity",
        linkIntent: { token, binding: bound.binding },
      });
      expect(outcome).toEqual({ kind: "refused", reason: "intent-invalid" });
      const accounts = await db
        .select({ providerId: schema.account.providerId })
        .from(schema.account)
        .where(eq(schema.account.userId, holder));
      expect(accounts.map((a) => a.providerId)).toEqual(["credential"]);
      expect(await hasAdminSetPassword({ runner: db, userId: holder })).toBe(true);
    });

    it("directory role sync takes over too, keeping the identity that signed in", async () => {
      const user = await insertBootstrapUser({
        db,
        email: "dir@example.com",
        invitedPending: false,
      });
      const { ownedClientId } = await actAsBootstrapHolder({ db, userId: user });
      await db.insert(schema.account).values({
        id: crypto.randomUUID(),
        accountId: "dir-nameid",
        providerId: "saml",
        userId: user,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const takeover = await db.transaction((tx) =>
        takeOverBootstrapAccount({
          runner: tx,
          userId: user,
          reason: "directory-roles-added",
          keepAccount: { providerId: "saml", accountId: "dir-nameid" },
        }),
      );
      expect(takeover.taken).toBe(true);
      expect(await credentialsLeft({ db, userId: user, ownedClientId })).toEqual(
        EVERYTHING_REVOKED,
      );
    });

    it("an account that chose its own password is never touched", async () => {
      const id = crypto.randomUUID();
      const now = new Date();
      await db.insert(schema.user).values({
        id,
        email: "self@example.com",
        name: "Self",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      });
      await db.insert(schema.account).values({
        id: crypto.randomUUID(),
        accountId: id,
        providerId: "credential",
        userId: id,
        password: "own-hash",
        createdAt: now,
        updatedAt: now,
      });
      const { ownedClientId } = await actAsBootstrapHolder({ db, userId: id });
      const takeover = await db.transaction((tx) =>
        takeOverBootstrapAccount({
          runner: tx,
          userId: id,
          reason: "directory-roles-added",
          keepAccount: undefined,
        }),
      );
      expect(takeover).toEqual({ taken: false, revokedSessionIds: [] });
      expect(await credentialsLeft({ db, userId: id, ownedClientId })).toEqual({
        signInMethods: ["credential"],
        sessions: 1,
        activeTokens: 1,
        oauthAccessTokens: 1,
        oauthConsents: 1,
        ownedClientDisabled: false,
      });
    });
  },
);

// ---------------------------------------------------------------------------
// Migration 0021 on a populated database (invites from before it)
// ---------------------------------------------------------------------------

const JournalSchema = z
  .object({ entries: z.array(z.object({ tag: z.string() }).passthrough()) })
  .passthrough();

/** A copy of the migrations folder holding only the chain up to `lastTag`. */
function migrationsUpTo({ lastTag }: { lastTag: string }): string {
  const dir = mkdtempSync(join(tmpdir(), "auth-migrations-"));
  cpSync(migrationsFolder, dir, { recursive: true });
  const journalPath = join(dir, "meta", "_journal.json");
  const journal = JournalSchema.parse(JSON.parse(readFileSync(journalPath, "utf8")));
  const end = journal.entries.findIndex((e) => e.tag === lastTag);
  if (end === -1) throw new Error(`no migration ${lastTag}`);
  writeFileSync(
    journalPath,
    JSON.stringify({ ...journal, entries: journal.entries.slice(0, end + 1) }),
  );
  return dir;
}

describe.skipIf(!isIntegrationEnabled())(
  "migration 0021 backfills the bootstrap state (real Postgres)",
  () => {
    const cleanups: Array<() => Promise<void> | void> = [];
    afterAll(async () => {
      for (const cleanup of cleanups.toReversed()) await cleanup();
    });

    it("marks recorded fingerprints and pre-0020 invites with a password, nothing else", async () => {
      const partial = migrationsUpTo({ lastTag: "0020_skinny_vermin" });
      cleanups.push(() => rmSync(partial, { recursive: true, force: true }));
      const before = await withTestDb({ schema, migrationsFolder: partial });
      await before.pool.query(
        `INSERT INTO "user" (id, name, email, email_verified, invited_pending, admin_password_fingerprint, created_at, updated_at) VALUES
           ('u-fp', 'Fp', 'fp@example.com', true, false, 'abc', '2025-01-01', '2025-01-01'),
           ('u-old-invite', 'Old', 'old@example.com', true, true, NULL, '2025-01-01', '2025-01-01'),
           ('u-invite-nopw', 'NoPw', 'nopw@example.com', true, true, NULL, '2025-01-01', '2025-01-01'),
           ('u-self', 'Self', 'self@example.com', false, false, NULL, '2025-01-01', '2025-01-01')`,
      );
      await before.pool.query(
        `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at) VALUES
           ('a-fp', 'u-fp', 'credential', 'u-fp', 'h', '2025-01-01', '2025-01-01'),
           ('a-old', 'u-old-invite', 'credential', 'u-old-invite', 'h', '2025-01-01', '2025-01-01'),
           ('a-self', 'u-self', 'credential', 'u-self', 'h', '2025-01-01', '2025-01-01')`,
      );
      await before.pool.end();

      const after = await withTestDb({
        schema,
        migrationsFolder,
        schemaName: before.schema,
      });
      cleanups.push(() => after.dispose());
      const rows = z
        .array(z.object({ id: z.string(), admin_set_password: z.boolean() }))
        .parse(
          (
            await after.pool.query(
              `SELECT id, admin_set_password FROM "user" ORDER BY id`,
            )
          ).rows,
        );
      expect(Object.fromEntries(rows.map((r) => [r.id, r.admin_set_password]))).toEqual({
        "u-fp": true,
        "u-invite-nopw": false,
        "u-old-invite": true,
        "u-self": false,
      });
      const column = await after.pool.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = $1 AND table_name = 'user' AND column_name = 'admin_password_fingerprint'`,
        [before.schema],
      );
      expect(column.rows).toHaveLength(0);
    });
  },
);
