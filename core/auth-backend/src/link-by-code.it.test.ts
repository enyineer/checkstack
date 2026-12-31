/**
 * "Send me a code" (account linking case (d)) against REAL Postgres with the
 * plugin's migrations.
 *
 * Pins the security properties: a code goes ONLY to a channel the existing
 * account confirmed before (never to an address the identity provider
 * asserted), only the browser holding the link-flow cookie can use it, a code
 * is bound to its request and user, it is single use, "This wasn't me" kills
 * the request, and an account with no confirmed channel falls back to
 * administrator approval.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { and, eq } from "drizzle-orm";
import {
  createFakeVerificationService,
  isIntegrationEnabled,
  withTestDb,
  type FakeVerificationService,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { resolveText } from "@checkstack/common";
import * as schema from "./schema";
import {
  applyExternalLogin,
  listIdentityAuditEvents,
} from "./account-linking-store";
import { createLinkByCodeService, type LinkByCodeService } from "./link-by-code";
import { createLinkCodeChannelRegistry } from "./link-code-channels";
import type {
  LinkCodeChannelProvider,
  LinkCodeMessage,
} from "@checkstack/auth-backend-api";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

type Db = TestDb<typeof schema>["db"];

interface Delivery {
  userId: string;
  channelId: string;
  /** Where the message physically went. */
  contact: string;
  message: LinkCodeMessage;
}

/**
 * A notification-like provider: email goes to the verified address auth
 * passes; a chat channel exists only for users given one.
 */
function recordingProvider({
  chatUsers,
}: {
  chatUsers: Set<string>;
}): LinkCodeChannelProvider & { deliveries: Delivery[] } {
  const deliveries: Delivery[] = [];
  const channelsOf = (userId: string, verifiedEmail: string | undefined) => [
    ...(verifiedEmail
      ? [
          {
            id: "email:smtp",
            kind: "email",
            label: "Email",
            requiresVerifiedEmail: true,
          },
        ]
      : []),
    ...(chatUsers.has(userId)
      ? [{ id: "chat:telegram", kind: "chat", label: "Telegram" }]
      : []),
  ];
  return {
    id: "recording",
    deliveries,
    listChannels: async ({ userId, verifiedEmail }) => channelsOf(userId, verifiedEmail),
    deliver: async ({ userId, verifiedEmail, channelId, message }) => {
      if (!channelsOf(userId, verifiedEmail).some((c) => c.id === channelId)) {
        return { ok: false, code: "unknown-channel" };
      }
      deliveries.push({
        userId,
        channelId,
        contact: channelId === "email:smtp" ? (verifiedEmail ?? "") : `telegram:${userId}`,
        message,
      });
      return { ok: true };
    },
  };
}

async function insertUser({
  db,
  email,
  emailVerified,
}: {
  db: Db;
  email: string;
  emailVerified: boolean;
}): Promise<string> {
  const id = crypto.randomUUID();
  const now = new Date();
  await db.insert(schema.user).values({
    id,
    email,
    name: email,
    emailVerified,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

const codeIn = (delivery: Delivery | undefined): string =>
  (resolveText(delivery?.message.body ?? "").match(/\*\*(\d{3}) (\d{3})\*\*/) ?? [])
    .slice(1)
    .join("");

describe.skipIf(!isIntegrationEnabled())(
  "link by code (real Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    let db: Db;
    let verification: FakeVerificationService;
    let provider: ReturnType<typeof recordingProvider>;
    let chatUsers: Set<string>;
    let service: LinkByCodeService;
    let revokedSessions: string[] = [];

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      db = testDb.db;
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    beforeEach(async () => {
      await testDb.pool.query(
        `TRUNCATE "user", account, session, auth_account_link_requests, auth_account_link_intents, auth_account_link_flows, auth_identity_audit_events CASCADE`,
      );
      revokedSessions = [];
      verification = createFakeVerificationService();
      chatUsers = new Set();
      provider = recordingProvider({ chatUsers });
      const channels = createLinkCodeChannelRegistry();
      channels.register({ provider, owner: { pluginId: "notification" } });
      service = createLinkByCodeService({
        db,
        verification,
        channels,
        providerName: (id) => (id === "saml" ? "SAML 'Corp IdP'" : id),
        baseUrl: "https://checkstack.example",
        onSessionsRevoked: async (ids) => {
          revokedSessions.push(...ids);
        },
      });
    });

    /** An IdP asserts `email` for a new external identity. */
    const attempt = async ({
      email,
      accountId = "attacker-1",
      providerId = "saml",
    }: {
      email: string;
      accountId?: string;
      providerId?: string;
    }) => {
      const outcome = await applyExternalLogin({
        db,
        providerId,
        accountId,
        email,
        name: "Asserted Name",
        password: undefined,
        issuer: undefined,
        linkIntent: undefined,
        emailIsPlaceholder: false,
        isRegistrationAllowed: async () => true,
      });
      if (outcome.kind !== "link-request" || !outcome.linkFlowToken) {
        throw new Error(`expected a pending link request, got ${outcome.kind}`);
      }
      return { requestId: outcome.requestId, token: outcome.linkFlowToken };
    };

    const accountsOf = async (userId: string) =>
      (
        await db
          .select({ providerId: schema.account.providerId, accountId: schema.account.accountId })
          .from(schema.account)
          .where(eq(schema.account.userId, userId))
      ).map((r) => `${r.providerId}:${r.accountId}`);

    const statusOf = async (requestId: string) => {
      const [row] = await db
        .select()
        .from(schema.accountLinkRequest)
        .where(eq(schema.accountLinkRequest.id, requestId));
      return row;
    };

    it("HIJACK: the code goes to the victim, so the attacker's browser cannot finish", async () => {
      const victim = await insertUser({ db, email: "victim@example.com", emailVerified: true });
      const { requestId, token } = await attempt({ email: "victim@example.com" });

      const pending = await service.getPending({ token });
      expect(pending).toMatchObject({
        status: "pending",
        providerName: "SAML 'Corp IdP'",
        channels: [{ id: "email:smtp", kind: "email", label: "Email to v•••@example.com" }],
      });
      expect(await service.sendCode({ token, channelId: "email:smtp" })).toMatchObject({ ok: true });

      // The code reached the victim's own confirmed address, naming the requester.
      expect(provider.deliveries).toHaveLength(1);
      expect(provider.deliveries[0].userId).toBe(victim);
      expect(resolveText(provider.deliveries[0].message.body)).toContain(
        `Someone signing in with SAML 'Corp IdP' as "attacker-1" (Asserted Name, victim@example.com)`,
      );
      expect(provider.deliveries[0].message.action.url).toBe(
        `https://checkstack.example/auth/link-requests/${requestId}/not-me`,
      );

      // Without the code the attacker can only guess, and the guess lock ends it.
      for (let i = 0; i < 4; i++) {
        expect(await service.confirm({ token, code: "000000" })).toMatchObject({
          ok: false,
          reason: "wrong",
        });
      }
      expect(await service.confirm({ token, code: "000000" })).toEqual({
        ok: false,
        reason: "locked",
      });
      expect(await service.confirm({ token, code: codeIn(provider.deliveries[0]) })).toMatchObject({
        ok: false,
      });
      expect(await accountsOf(victim)).toEqual([]);
      expect((await statusOf(requestId))?.status).toBe("pending");
    });

    it("never sends to the address the provider asserted, only to the stored verified one", async () => {
      // Stored with different casing: the request matches case-insensitively,
      // but the code must go to the STORED address.
      const owner = await insertUser({ db, email: "Jane.Doe@Acme.com", emailVerified: true });
      const { token } = await attempt({ email: "jane.doe@acme.com" });
      await service.sendCode({ token, channelId: "email:smtp" });
      expect(provider.deliveries.map((d) => [d.userId, d.contact])).toEqual([
        [owner, "Jane.Doe@Acme.com"],
      ]);
    });

    it("an unverified email is not a channel: no code, administrator approval instead", async () => {
      await insertUser({ db, email: "unverified@example.com", emailVerified: false });
      const { token } = await attempt({ email: "unverified@example.com" });
      expect(await service.getPending({ token })).toMatchObject({ status: "pending", channels: [] });
      expect(await service.sendCode({ token, channelId: "email:smtp" })).toEqual({
        ok: false,
        reason: "unknown-channel",
      });
      expect(provider.deliveries).toEqual([]);
      expect(verification.issued).toEqual([]);
    });

    it("a directory placeholder email is never a channel, even when flagged verified", async () => {
      await insertUser({ db, email: "jdoe@ldap.local", emailVerified: true });
      const { token } = await attempt({ email: "jdoe@ldap.local" });
      expect(await service.getPending({ token })).toMatchObject({ channels: [] });
      expect(await service.sendCode({ token, channelId: "email:smtp" })).toMatchObject({ ok: false });
      expect(provider.deliveries).toEqual([]);
    });

    it("a linked chat channel works without a verified email, and the owner picks the channel", async () => {
      const owner = await insertUser({ db, email: "chat@example.com", emailVerified: false });
      chatUsers.add(owner);
      const { requestId, token } = await attempt({ email: "chat@example.com" });
      expect(await service.getPending({ token })).toMatchObject({
        channels: [{ id: "chat:telegram", kind: "chat" }],
      });
      await service.sendCode({ token, channelId: "chat:telegram" });
      expect(provider.deliveries[0].contact).toBe(`telegram:${owner}`);

      // The open code is reported back so the page shows the code field.
      expect(await service.getPending({ token })).toMatchObject({
        codeSent: { channelId: "chat:telegram" },
      });

      expect(await service.confirm({ token, code: codeIn(provider.deliveries[0]) })).toEqual({
        ok: true,
        userId: owner,
      });
      expect(await accountsOf(owner)).toEqual(["saml:attacker-1"]);
      const request = await statusOf(requestId);
      expect(request?.status).toBe("approved");
      expect(request?.decidedBy).toBe("owner");
      const audit = await listIdentityAuditEvents({ db, limit: 10 });
      expect(audit.map((e) => e.action)).toContain("link-request-approved-by-owner");
      const entry = audit.find((e) => e.action === "link-request-approved-by-owner");
      expect(entry?.actorId).toBe(owner);
      expect(entry?.targetUserId).toBe(owner);
    });

    it("M4: a bootstrap account offers only its verified email; the owner's code takes it over", async () => {
      const owner = await insertUser({ db, email: "boot@example.com", emailVerified: true });
      // Whoever knew the administrator-set password linked a chat account
      // and kept a session.
      await db.update(schema.user).set({ adminSetPassword: true }).where(eq(schema.user.id, owner));
      await db.insert(schema.account).values({
        id: crypto.randomUUID(),
        accountId: owner,
        providerId: "credential",
        userId: owner,
        password: "admin-chosen-hash",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const sessionId = crypto.randomUUID();
      await db.insert(schema.session).values({
        id: sessionId,
        userId: owner,
        token: crypto.randomUUID(),
        expiresAt: new Date(Date.now() + 3_600_000),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      chatUsers.add(owner);
      const { token } = await attempt({ email: "boot@example.com", accountId: "real-person" });

      const pending = await service.getPending({ token });
      expect(pending).toMatchObject({ channels: [{ id: "email:smtp", kind: "email" }] });
      expect(await service.sendCode({ token, channelId: "chat:telegram" })).toEqual({
        ok: false,
        reason: "unknown-channel",
      });

      await service.sendCode({ token, channelId: "email:smtp" });
      expect(await service.confirm({ token, code: codeIn(provider.deliveries[0]) })).toEqual({
        ok: true,
        userId: owner,
      });
      expect(await accountsOf(owner)).toEqual(["saml:real-person"]);
      expect(revokedSessions).toEqual([sessionId]);
      const [row] = await db
        .select({ adminSetPassword: schema.user.adminSetPassword })
        .from(schema.user)
        .where(eq(schema.user.id, owner));
      expect(row.adminSetPassword).toBe(false);
    });

    it("REPLAY: a used code and its flow are spent", async () => {
      const owner = await insertUser({ db, email: "replay@example.com", emailVerified: true });
      const { token } = await attempt({ email: "replay@example.com" });
      await service.sendCode({ token, channelId: "email:smtp" });
      const code = codeIn(provider.deliveries[0]);
      expect(await service.confirm({ token, code })).toEqual({ ok: true, userId: owner });
      expect(await service.confirm({ token, code })).toEqual({
        ok: false,
        reason: "no-pending-link",
      });
      expect(await service.getPending({ token })).toEqual({ status: "none" });
      expect(await accountsOf(owner)).toEqual(["saml:attacker-1"]);
    });

    it("WRONG REQUEST / WRONG USER: a code from another request never approves this one", async () => {
      await insertUser({ db, email: "a@example.com", emailVerified: true });
      await insertUser({ db, email: "b@example.com", emailVerified: true });
      const a = await attempt({ email: "a@example.com", accountId: "ext-a" });
      const b = await attempt({ email: "b@example.com", accountId: "ext-b" });
      await service.sendCode({ token: a.token, channelId: "email:smtp" });
      await service.sendCode({ token: b.token, channelId: "email:smtp" });
      const codeForA = codeIn(provider.deliveries[0]);
      expect(await service.confirm({ token: b.token, code: codeForA })).toMatchObject({
        ok: false,
        reason: "wrong",
      });
      expect((await statusOf(b.requestId))?.status).toBe("pending");
    });

    it("ANOTHER BROWSER: without this browser's flow cookie nothing is pending", async () => {
      await insertUser({ db, email: "c@example.com", emailVerified: true });
      const { token } = await attempt({ email: "c@example.com" });
      await service.sendCode({ token, channelId: "email:smtp" });
      const code = codeIn(provider.deliveries[0]);
      for (const other of [undefined, "x".repeat(40)]) {
        expect(await service.getPending({ token: other })).toEqual({ status: "none" });
        expect(await service.confirm({ token: other, code })).toEqual({
          ok: false,
          reason: "no-pending-link",
        });
      }
    });

    it("THIS WASN'T ME: denies the request, kills the code and records it; only for the target", async () => {
      const owner = await insertUser({ db, email: "d@example.com", emailVerified: true });
      const stranger = await insertUser({ db, email: "e@example.com", emailVerified: true });
      const { requestId, token } = await attempt({ email: "d@example.com" });
      await service.sendCode({ token, channelId: "email:smtp" });
      const code = codeIn(provider.deliveries[0]);

      expect(await service.getMyRequest({ userId: stranger, requestId })).toBeUndefined();
      expect(await service.reportNotMe({ userId: stranger, requestId })).toBe("not-found");

      expect(await service.getMyRequest({ userId: owner, requestId })).toMatchObject({
        status: "pending",
        providerName: "SAML 'Corp IdP'",
      });
      expect(await service.reportNotMe({ userId: owner, requestId })).toBe("denied");
      expect(await service.reportNotMe({ userId: owner, requestId })).toBe("already-denied");

      // The waiting browser learns about the denial from its status read.
      expect(await service.getPending({ token })).toEqual({ status: "none", denied: true });
      expect(await service.sendCode({ token, channelId: "email:smtp" })).toEqual({
        ok: false,
        reason: "no-pending-link",
      });

      expect(await service.confirm({ token, code })).toEqual({
        ok: false,
        reason: "no-pending-link",
      });
      expect(await accountsOf(owner)).toEqual([]);
      const request = await statusOf(requestId);
      expect(request?.status).toBe("denied");
      expect(request?.decidedBy).toBe(owner);
      const audit = await listIdentityAuditEvents({ db, limit: 10 });
      expect(audit.map((e) => e.action)).toContain("link-request-reported-not-me");

      // The same identity signing in again stays denied, with no new flow.
      const again = await applyExternalLogin({
        db,
        providerId: "saml",
        accountId: "attacker-1",
        email: "d@example.com",
        name: "Asserted Name",
        password: undefined,
        issuer: undefined,
        linkIntent: undefined,
        emailIsPlaceholder: false,
        isRegistrationAllowed: async () => true,
      });
      expect(again).toMatchObject({ kind: "link-request", status: "denied", linkFlowToken: undefined });
    });

    it("an identity linked elsewhere in the meantime is never moved", async () => {
      const owner = await insertUser({ db, email: "f@example.com", emailVerified: true });
      const other = await insertUser({ db, email: "g@example.com", emailVerified: true });
      const { token } = await attempt({ email: "f@example.com", accountId: "shared" });
      await service.sendCode({ token, channelId: "email:smtp" });
      await db.insert(schema.account).values({
        id: crypto.randomUUID(),
        accountId: "shared",
        providerId: "saml",
        userId: other,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      expect(await service.confirm({ token, code: codeIn(provider.deliveries[0]) })).toEqual({
        ok: false,
        reason: "identity-owned-by-other-user",
      });
      expect(await accountsOf(owner)).toEqual([]);
      const [row] = await db
        .select()
        .from(schema.account)
        .where(and(eq(schema.account.providerId, "saml"), eq(schema.account.accountId, "shared")));
      expect(row.userId).toBe(other);
    });

    it("rate limits come from the verification service", async () => {
      await insertUser({ db, email: "h@example.com", emailVerified: true });
      const { token } = await attempt({ email: "h@example.com" });
      const results = [];
      for (let i = 0; i < 4; i++) {
        results.push(await service.sendCode({ token, channelId: "email:smtp" }));
      }
      expect(results.slice(0, 3).every((r) => r.ok)).toBe(true);
      expect(results[3]).toMatchObject({ ok: false, reason: "rate-limited" });
    });
  },
);
