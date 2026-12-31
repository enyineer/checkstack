/**
 * Behavioral authorization tests for "Sessions & connected apps" (RLAC rule 1:
 * handler-enforced authz is pinned by tests, not comments). The router is
 * built with an in-memory session store so each test asserts WHICH account a
 * procedure acted on, for every principal kind: the account owner, another
 * user, an admin (`users.manage` / `strategies.manage`), and a service.
 */
import { fixtureRegistry } from "./test-strategies";
import { beforeEach, describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { type AuthUser } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { authAccess, type AccountSession } from "@checkstack/auth-common";
import type { SafeDatabase } from "@checkstack/backend-api";
import { createAuthRouter } from "./router";
import type { AccountSessionService } from "./account-sessions";
import { createNoopAuthCache, type AuthCache } from "./auth-cache";
import type * as schema from "./schema";
import { pluginMetadata } from "@checkstack/auth-common";

const rule = (r: { qualifiedId: string }) => r.qualifiedId;

const alice: AuthUser = {
  type: "user",
  id: "alice",
  accessRules: [],
  roles: ["users"],
};
const bob: AuthUser = { type: "user", id: "bob", accessRules: [], roles: [] };
const userAdmin: AuthUser = {
  type: "user",
  id: "admin",
  accessRules: [rule(authAccess.users.manage)],
  roles: [],
};
const mcpAdmin: AuthUser = {
  type: "user",
  id: "mcp-admin",
  accessRules: [rule(authAccess.strategies)],
  roles: [],
};
const service: AuthUser = { type: "service", pluginId: "some-plugin" };

interface StoredSession {
  userId: string;
  kind: "browser" | "oauth-client";
  id: string;
}

/** In-memory store with the same owner-scoping contract as the SQL one. */
function createFakeStore() {
  let rows: StoredSession[] = [];
  const service: AccountSessionService = {
    list: async ({ userId, currentSessionId }) =>
      rows
        .filter((r) => r.userId === userId)
        .map(
          (r): AccountSession => ({
            kind: r.kind,
            id: r.id,
            label: r.id,
            userAgent: null,
            ipAddress: null,
            createdAt: new Date(0),
            lastActiveAt: new Date(0),
            expiresAt: null,
            scopes: [],
            offlineAccess: false,
            current: r.kind === "browser" && r.id === currentSessionId,
          }),
        ),
    revokeBrowserSession: async ({ userId, sessionId }) => {
      const hit = rows.filter(
        (r) => r.kind === "browser" && r.userId === userId && r.id === sessionId,
      );
      rows = rows.filter((r) => !hit.includes(r));
      return hit.map((r) => r.id);
    },
    revokeOAuthClient: async ({ userId, clientId }) => {
      const before = rows.length;
      rows = rows.filter(
        (r) =>
          !(r.kind === "oauth-client" && r.userId === userId && r.id === clientId),
      );
      return rows.length < before;
    },
    revokeAll: async ({ userId, exceptSessionId, includeOAuthClients }) => {
      const hit = rows.filter(
        (r) =>
          r.userId === userId &&
          ((r.kind === "browser" && r.id !== exceptSessionId) ||
            (r.kind === "oauth-client" && includeOAuthClients)),
      );
      rows = rows.filter((r) => !hit.includes(r));
      return {
        browserSessionIds: hit.filter((r) => r.kind === "browser").map((r) => r.id),
        oauthClientIds: hit
          .filter((r) => r.kind === "oauth-client")
          .map((r) => r.id),
      };
    },
    listOAuthClients: async () => [],
    deleteOAuthClient: async ({ clientId }) => {
      const before = rows.length;
      rows = rows.filter((r) => !(r.kind === "oauth-client" && r.id === clientId));
      return rows.length < before;
    },
  };
  return {
    service,
    seed: (r: StoredSession[]) => {
      rows = [...r];
    },
    ids: () => rows.map((r) => `${r.userId}:${r.id}`).toSorted(),
  };
}

function recordingCache() {
  const revoked: string[] = [];
  const cache: AuthCache = {
    ...createNoopAuthCache(),
    markSessionsRevoked: async (ids) => {
      revoked.push(...ids);
    },
  };
  return { cache, revoked };
}

describe("sessions & connected apps router", () => {
  const store = createFakeStore();
  let marker = recordingCache();
  // The caller's "current" browser session, as resolved from its cookie.
  let currentSessionId: string | undefined;

  const audited: string[] = [];

  const build = () =>
    createAuthRouter(
      // The only write of these handlers' own: the audit entry.
      {
        insert: () => ({ values: async (row: { action: string }) => void audited.push(row.action) }),
      } as unknown as SafeDatabase<typeof schema>,
      fixtureRegistry({ strategies: [] }),
      async () => {},
      {} as never,
      { getAccessRules: () => [] },
      () => undefined,
      undefined,
      undefined,
      marker.cache,
      {
        accountSessions: store.service,
        resolveCurrentSessionId: async () => currentSessionId,
      },
    );

  const ctx = (user: AuthUser) => ({
    context: createMockRpcContext({ user, pluginMetadata }),
  });

  beforeEach(() => {
    marker = recordingCache();
    currentSessionId = undefined;
    store.seed([
      { userId: "alice", kind: "browser", id: "a-laptop" },
      { userId: "alice", kind: "browser", id: "a-phone" },
      { userId: "alice", kind: "oauth-client", id: "opencode" },
      { userId: "bob", kind: "browser", id: "b-laptop" },
      { userId: "bob", kind: "oauth-client", id: "opencode" },
    ]);
  });

  describe("self-service (account owner)", () => {
    it("lists only the caller's own sessions and marks the current one", async () => {
      currentSessionId = "a-laptop";
      const { sessions } = await call(
        build().listMySessions,
        undefined,
        ctx(alice),
      );
      expect(sessions.map((s) => s.id).toSorted()).toEqual([
        "a-laptop",
        "a-phone",
        "opencode",
      ]);
      expect(sessions.find((s) => s.current)?.id).toBe("a-laptop");
    });

    it("revokes an own browser session and marks it revoked in the shared cache", async () => {
      const result = await call(
        build().revokeMySession,
        { kind: "browser", id: "a-phone" },
        ctx(alice),
      );
      expect(result).toEqual({ revoked: true });
      expect(store.ids()).not.toContain("alice:a-phone");
      expect(marker.revoked).toEqual(["a-phone"]);
    });

    it("revokes an own OAuth client without touching another user's grant", async () => {
      await call(
        build().revokeMySession,
        { kind: "oauth-client", id: "opencode" },
        ctx(alice),
      );
      expect(store.ids()).not.toContain("alice:opencode");
      expect(store.ids()).toContain("bob:opencode");
    });

    it("sign out everywhere keeps the current session and revokes OAuth clients", async () => {
      currentSessionId = "a-laptop";
      const result = await call(
        build().revokeAllMyOtherSessions,
        {},
        ctx(alice),
      );
      expect(result).toEqual({
        revokedBrowserSessions: 1,
        revokedOAuthClients: 1,
      });
      expect(store.ids()).toEqual(["alice:a-laptop", "bob:b-laptop", "bob:opencode"]);
      expect(marker.revoked).toEqual(["a-phone"]);
    });

    it("sign out everywhere can leave OAuth clients connected", async () => {
      currentSessionId = "a-laptop";
      await call(
        build().revokeAllMyOtherSessions,
        { includeOAuthClients: false },
        ctx(alice),
      );
      expect(store.ids()).toContain("alice:opencode");
    });
  });

  describe("another user", () => {
    it("cannot revoke someone else's browser session by id", async () => {
      const result = await call(
        build().revokeMySession,
        { kind: "browser", id: "a-laptop" },
        ctx(bob),
      );
      expect(result).toEqual({ revoked: false });
      expect(store.ids()).toContain("alice:a-laptop");
      expect(marker.revoked).toEqual([]);
    });

    it("never sees another user's sessions in their own list", async () => {
      const { sessions } = await call(build().listMySessions, undefined, ctx(bob));
      expect(sessions.map((s) => s.id).toSorted()).toEqual([
        "b-laptop",
        "opencode",
      ]);
    });

    it("is denied the admin procedures without users.manage", async () => {
      await expect(
        call(build().listUserSessions, { userId: "alice" }, ctx(bob)),
      ).rejects.toThrow();
      await expect(
        call(
          build().revokeUserSession,
          { userId: "alice", kind: "browser", id: "a-laptop" },
          ctx(bob),
        ),
      ).rejects.toThrow();
      await expect(
        call(build().revokeAllUserSessions, { userId: "alice" }, ctx(bob)),
      ).rejects.toThrow();
      await expect(
        call(build().deleteOAuthClient, { clientId: "opencode" }, ctx(bob)),
      ).rejects.toThrow();
      expect(store.ids()).toHaveLength(5);
    });
  });

  describe("admin", () => {
    it("lists and revokes any user's sessions", async () => {
      const { sessions } = await call(
        build().listUserSessions,
        { userId: "alice" },
        ctx(userAdmin),
      );
      expect(sessions).toHaveLength(3);

      await call(
        build().revokeUserSession,
        { userId: "alice", kind: "browser", id: "a-laptop" },
        ctx(userAdmin),
      );
      expect(store.ids()).not.toContain("alice:a-laptop");
      expect(marker.revoked).toEqual(["a-laptop"]);
    });

    it("signs another user out everywhere, keeping no session", async () => {
      // The admin's OWN current session must not shield the target's sessions.
      currentSessionId = "a-laptop";
      await call(
        build().revokeAllUserSessions,
        { userId: "alice" },
        ctx(userAdmin),
      );
      expect(store.ids()).toEqual(["bob:b-laptop", "bob:opencode"]);
    });

    it("records connected apps an administrator takes away", async () => {
      audited.length = 0;
      await call(
        build().revokeAllUserSessions,
        { userId: "alice", includeOAuthClients: true },
        ctx(userAdmin),
      );
      expect(audited).toEqual(["user-access-revoked"]);
    });

    it("deletes an OAuth client for every user (strategies.manage)", async () => {
      const result = await call(
        build().deleteOAuthClient,
        { clientId: "opencode" },
        ctx(mcpAdmin),
      );
      expect(result).toEqual({ deleted: true });
      expect(store.ids()).toEqual(["alice:a-laptop", "alice:a-phone", "bob:b-laptop"]);
    });

    it("users.manage alone cannot delete OAuth clients", async () => {
      await expect(
        call(build().deleteOAuthClient, { clientId: "opencode" }, ctx(userAdmin)),
      ).rejects.toThrow();
    });
  });

  describe("principals without a session of their own", () => {
    it("refuses an access token or a connected app, which would read IP addresses and devices", async () => {
      for (const user of [
        { ...alice, credential: { kind: "personal-access-token", tokenId: "pat-1" } },
        {
          ...alice,
          credential: { kind: "oauth-token", scopes: ["checkstack:read"], grantedRules: [], maxEffect: "read" },
        },
      ] satisfies AuthUser[]) {
        await expect(call(build().listMySessions, undefined, ctx(user))).rejects.toMatchObject({ code: "FORBIDDEN" });
      }
    });

    it("is rejected by every session procedure (services own no sessions)", async () => {
      await expect(
        call(build().listMySessions, undefined, ctx(service)),
      ).rejects.toThrow();
      await expect(
        call(
          build().revokeMySession,
          { kind: "browser", id: "a-laptop" },
          ctx(service),
        ),
      ).rejects.toThrow();
      await expect(
        call(build().revokeAllMyOtherSessions, {}, ctx(service)),
      ).rejects.toThrow();
      expect(store.ids()).toHaveLength(5);
    });
  });
});
