/**
 * Behavioral authorization tests for the personal access token procedures
 * (RLAC rule 1: handler-enforced authz is pinned by tests, not comments).
 * Principals: the owner, another user, a user holding only a team grant (no
 * global rule), a PAT-authenticated caller, an OAuth (MCP) caller, an admin and
 * a service. The router is wired to an in-memory store with the same
 * owner-scoping contract as the SQL one.
 */
import { fixtureRegistry } from "./test-strategies";
import { beforeEach, describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { type AuthUser, type SafeDatabase } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import {
  authAccess,
  pluginMetadata,
  MAX_PERSONAL_ACCESS_TOKEN_DAYS,
  type PersonalAccessToken,
} from "@checkstack/auth-common";
import { createAuthRouter } from "./router";
import {
  type PersonalAccessTokenStore,
} from "./personal-access-tokens";
import type * as schema from "./schema";

const rule = (r: { qualifiedId: string }) => r.qualifiedId;

const alice: AuthUser = {
  type: "user",
  id: "alice",
  accessRules: [],
  roles: ["users"],
};
const bob: AuthUser = { type: "user", id: "bob", accessRules: [], roles: [] };
// A team-scoped user: no global rule at all, only a team grant elsewhere.
const teamOnly = {
  type: "user",
  id: "team-only",
  accessRules: [],
  roles: [],
  teamIds: ["team-1"],
} as unknown as AuthUser;
const admin: AuthUser = {
  type: "user",
  id: "admin",
  accessRules: [rule(authAccess.users.manage)],
  roles: [],
};
const viaPat: AuthUser = {
  ...alice,
  credential: { kind: "personal-access-token", tokenId: "pat-1" },
};
const viaOAuth: AuthUser = {
  ...alice,
  credential: {
    kind: "oauth-token",
    scopes: ["checkstack:read"],
    grantedRules: [],
    maxEffect: "destructive",
  },
};
const service: AuthUser = { type: "service", pluginId: "some-plugin" };

interface Row {
  userId: string;
  token: PersonalAccessToken;
}

function createFakeStore() {
  let rows: Row[] = [];
  let failCreateWith: string | undefined;
  let counter = 0;
  const store = {
    create: async ({
      userId,
      name,
      expiresInDays,
    }: {
      userId: string;
      name: string;
      expiresInDays: number;
    }) => {
      if (failCreateWith) throw new Error(failCreateWith);
      counter += 1;
      const token: PersonalAccessToken = {
        id: `tok-${counter}`,
        name,
        prefix: `ckpat_${counter}`,
        createdAt: new Date(0),
        expiresAt: new Date(expiresInDays * 86_400_000),
        lastUsedAt: null,
        revokedAt: null,
        status: "active",
      };
      rows.push({ userId, token });
      return { token: `secret-${counter}`, personalAccessToken: token };
    },
    list: async ({ userId }: { userId: string }) =>
      rows.filter((r) => r.userId === userId).map((r) => r.token),
    revoke: async ({ userId, id }: { userId: string; id: string }) => {
      const hit = rows.find(
        (r) => r.userId === userId && r.token.id === id && !r.token.revokedAt,
      );
      if (!hit) return false;
      hit.token = { ...hit.token, revokedAt: new Date(1), status: "revoked" };
      return true;
    },
  };
  return {
    store: store as unknown as PersonalAccessTokenStore,
    seed: (r: Row[]) => {
      rows = [...r];
    },
    failCreate: (message: string | undefined) => {
      failCreateWith = message;
    },
    owners: () => rows.map((r) => `${r.userId}:${r.token.id}`).toSorted(),
  };
}

function seededToken({ id, name }: { id: string; name: string }) {
  const token: PersonalAccessToken = {
    id,
    name,
    prefix: `ckpat_${id}`,
    createdAt: new Date(0),
    expiresAt: new Date(86_400_000),
    lastUsedAt: null,
    revokedAt: null,
    status: "active",
  };
  return token;
}

describe("personal access token router", () => {
  const fake = createFakeStore();

  const build = () =>
    createAuthRouter(
      {} as unknown as SafeDatabase<typeof schema>,
      fixtureRegistry({ strategies: [] }),
      async () => {},
      {} as never,
      { getAccessRules: () => [] },
      () => undefined,
      undefined,
      undefined,
      undefined,
      { patStore: fake.store },
    );

  const ctxFor = (user: AuthUser) => {
    const context = createMockRpcContext({ user, pluginMetadata });
    return { context };
  };

  beforeEach(() => {
    fake.failCreate(undefined);
    fake.seed([
      { userId: "alice", token: seededToken({ id: "a-1", name: "ci" }) },
      { userId: "alice", token: seededToken({ id: "a-2", name: "laptop" }) },
      { userId: "bob", token: seededToken({ id: "b-1", name: "bob-ci" }) },
    ]);
  });

  describe("createPersonalAccessToken", () => {
    it("lets a signed-in user mint a token for their own account and announces it", async () => {
      const ctx = ctxFor(alice);
      const result = await call(
        build().createPersonalAccessToken,
        { name: "deploy", expiresInDays: 30 },
        ctx,
      );
      expect(result.token).toStartWith("secret-");
      expect(result.personalAccessToken.name).toBe("deploy");
      expect(fake.owners()).toContain(`alice:${result.personalAccessToken.id}`);
      const emit = ctx.context.emitHook as unknown as {
        mock: { calls: Array<[{ hook: unknown; payload: Record<string, unknown> }]> };
      };
      expect(emit.mock.calls).toHaveLength(1);
      expect(emit.mock.calls[0][0].payload).toMatchObject({
        action: "created",
        userId: "alice",
        tokenId: result.personalAccessToken.id,
      });
      // The hook payload never carries the secret.
      expect(JSON.stringify(emit.mock.calls[0][0].payload)).not.toContain("secret-");
    });

    it("lets a team-scoped user with no global rule mint their own token", async () => {
      const result = await call(
        build().createPersonalAccessToken,
        { name: "mine", expiresInDays: 7 },
        ctxFor(teamOnly),
      );
      expect(fake.owners()).toContain(`team-only:${result.personalAccessToken.id}`);
    });

    it("never mints for another account: an admin gets a token for themselves", async () => {
      const result = await call(
        build().createPersonalAccessToken,
        { name: "admin-token", expiresInDays: 7 },
        ctxFor(admin),
      );
      expect(fake.owners()).toContain(`admin:${result.personalAccessToken.id}`);
      expect(fake.owners().filter((o) => o.startsWith("alice:"))).toHaveLength(2);
    });

    it("refuses a request authenticated by a personal access token", async () => {
      await expect(
        call(
          build().createPersonalAccessToken,
          { name: "chain", expiresInDays: 7 },
          ctxFor(viaPat),
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(fake.owners()).toHaveLength(3);
    });

    it("refuses a request authenticated by an OAuth (MCP) token", async () => {
      await expect(
        call(
          build().createPersonalAccessToken,
          { name: "chain", expiresInDays: 7 },
          ctxFor(viaOAuth),
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(fake.owners()).toHaveLength(3);
    });

    it("rejects a service principal (services own no tokens)", async () => {
      await expect(
        call(
          build().createPersonalAccessToken,
          { name: "svc", expiresInDays: 7 },
          ctxFor(service),
        ),
      ).rejects.toBeDefined();
      expect(fake.owners()).toHaveLength(3);
    });

    it("surfaces a store refusal (token limit) as CONFLICT", async () => {
      fake.failCreate("You already have 50 active tokens. Revoke one first.");
      await expect(
        call(
          build().createPersonalAccessToken,
          { name: "one-too-many", expiresInDays: 7 },
          ctxFor(alice),
        ),
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: expect.stringContaining("50 active tokens"),
      });
    });

    it("validates the input: blank name, zero days and over-long lifetime", async () => {
      const router = build();
      await expect(
        call(
          router.createPersonalAccessToken,
          { name: "   ", expiresInDays: 7 },
          ctxFor(alice),
        ),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        call(
          router.createPersonalAccessToken,
          { name: "x", expiresInDays: 0 },
          ctxFor(alice),
        ),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        call(
          router.createPersonalAccessToken,
          { name: "x", expiresInDays: MAX_PERSONAL_ACCESS_TOKEN_DAYS + 1 },
          ctxFor(alice),
        ),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(fake.owners()).toHaveLength(3);
    });
  });

  describe("listPersonalAccessTokens", () => {
    it("returns only the caller's own tokens", async () => {
      const { tokens } = await call(
        build().listPersonalAccessTokens,
        undefined,
        ctxFor(alice),
      );
      expect(tokens.map((t) => t.id).toSorted()).toEqual(["a-1", "a-2"]);
    });

    it("never exposes another user's tokens, even to an admin", async () => {
      const { tokens } = await call(
        build().listPersonalAccessTokens,
        undefined,
        ctxFor(admin),
      );
      expect(tokens).toEqual([]);
    });

    it("returns an empty list for a user with a team grant only", async () => {
      const { tokens } = await call(
        build().listPersonalAccessTokens,
        undefined,
        ctxFor(teamOnly),
      );
      expect(tokens).toEqual([]);
    });

    it("lets a PAT-authenticated caller read its owner's tokens", async () => {
      const { tokens } = await call(
        build().listPersonalAccessTokens,
        undefined,
        ctxFor(viaPat),
      );
      expect(tokens.map((t) => t.id).toSorted()).toEqual(["a-1", "a-2"]);
    });

    it("rejects a service principal", async () => {
      await expect(
        call(build().listPersonalAccessTokens, undefined, ctxFor(service)),
      ).rejects.toBeDefined();
    });
  });

  describe("revokePersonalAccessToken", () => {
    it("revokes an own token and announces it", async () => {
      const ctx = ctxFor(alice);
      const result = await call(
        build().revokePersonalAccessToken,
        { id: "a-1" },
        ctx,
      );
      expect(result).toEqual({ revoked: true });
      const emit = ctx.context.emitHook as unknown as {
        mock: { calls: Array<[{ hook: unknown; payload: Record<string, unknown> }]> };
      };
      expect(emit.mock.calls).toHaveLength(1);
      expect(emit.mock.calls[0][0].payload).toMatchObject({
        action: "revoked",
        tokenId: "a-1",
        userId: "alice",
      });
    });

    it("cannot revoke another user's token: reports false and announces nothing", async () => {
      const ctx = ctxFor(bob);
      const result = await call(
        build().revokePersonalAccessToken,
        { id: "a-1" },
        ctx,
      );
      expect(result).toEqual({ revoked: false });
      const emit = ctx.context.emitHook as unknown as {
        mock: { calls: unknown[] };
      };
      expect(emit.mock.calls).toHaveLength(0);
      const { tokens } = await call(
        build().listPersonalAccessTokens,
        undefined,
        ctxFor(alice),
      );
      expect(tokens.find((t) => t.id === "a-1")?.status).toBe("active");
    });

    it("cannot revoke another user's token even as an admin", async () => {
      const result = await call(
        build().revokePersonalAccessToken,
        { id: "b-1" },
        ctxFor(admin),
      );
      expect(result).toEqual({ revoked: false });
    });

    it("reports false for an unknown id and for an already revoked token", async () => {
      const router = build();
      expect(
        await call(router.revokePersonalAccessToken, { id: "nope" }, ctxFor(alice)),
      ).toEqual({ revoked: false });
      await call(router.revokePersonalAccessToken, { id: "a-2" }, ctxFor(alice));
      expect(
        await call(router.revokePersonalAccessToken, { id: "a-2" }, ctxFor(alice)),
      ).toEqual({ revoked: false });
    });

    it("rejects a service principal", async () => {
      await expect(
        call(build().revokePersonalAccessToken, { id: "a-1" }, ctxFor(service)),
      ).rejects.toBeDefined();
    });

    it("validates the input: a missing id is rejected", async () => {
      await expect(
        call(
          build().revokePersonalAccessToken,
          {} as { id: string },
          ctxFor(alice),
        ),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });
  });
});
