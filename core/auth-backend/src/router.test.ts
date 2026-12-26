import { describe, it, expect, mock } from "bun:test";
import {
  fixturePasswordStrategy,
  fixtureRegistry,
  fixtureStrategy,
} from "./test-strategies";
import { createAuthRouter } from "./router";
import {
  ADMIN_ROLE_ID,
  DEFAULT_ROLE_ID,
  ANONYMOUS_ROLE_ID,
  APPLICATIONS_ROLE_ID,
} from "./role-ids";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { authAccess, pluginMetadata } from "@checkstack/auth-common";
import { call } from "@orpc/server";
import { z } from "zod";
import { secret, Versioned } from "@checkstack/common";
import * as schema from "./schema";
import { hashLinkIntentToken } from "./account-linking-store";

// Mock better-auth
const mockAuth: any = {
  handler: mock(),
  api: {
    getSession: mock(),
  },
};

/** Narrow an upsertExternalUser result to a sign-in (fails the test otherwise). */
function signedIn<T extends { outcome: string }>(
  result: T,
): Extract<T, { outcome: "signed-in" }> {
  if (result.outcome !== "signed-in") {
    throw new Error(`expected a sign-in, got ${result.outcome}`);
  }
  return result as Extract<T, { outcome: "signed-in" }>;
}

describe("Auth Router", () => {
  const mockUser = {
    type: "user" as const,
    id: "test-user",
    accessRules: ["*"],
    roles: ["admin"],
  } as any;

  const createChain = (data: any = []) => {
    const chain: any = {
      where: mock(() => chain),
      innerJoin: mock(() => chain),
      limit: mock(() => chain),
      offset: mock(() => chain),
      orderBy: mock(() => chain),
      groupBy: mock(() => chain),
      onConflictDoUpdate: mock(() => Promise.resolve()),
      then: (resolve: any) => Promise.resolve(resolve(data)),
    };
    return chain;
  };

  const mockDb: any = {
    select: mock(() => ({
      from: mock(() => createChain([])),
    })),
    insert: mock(() => ({
      values: mock(() => createChain()),
    })),
    delete: mock(() => ({
      where: mock(() => Promise.resolve()),
    })),
    // Raw SQL execution (used by the onboarding advisory lock). Resolves to an
    // empty result; the lock has no observable return in tests.
    execute: mock(() => Promise.resolve([])),
    transaction: mock((cb: any) => cb(mockDb)), // Updated reference to mockDb
  };

  // One fixture plugin owns the external strategies the upsert tests sign in
  // through (`auth-ldap-backend` is tolerated for `auth-ldap`).
  const mockRegistry = fixtureRegistry({
    strategies: [
      fixturePasswordStrategy(),
      fixtureStrategy({ id: "ldap", label: "LDAP" }),
      fixtureStrategy({ id: "saml", label: "SAML" }),
    ],
    ownerOf: {
      credential: "auth-credential",
      ldap: "auth-ldap",
      saml: "auth-ldap",
    },
  });

  const mockConfigService: any = {
    get: mock(() => Promise.resolve(undefined)),
    getRedacted: mock(() => Promise.resolve({})),
    set: mock(() => Promise.resolve()),
    delete: mock(() => Promise.resolve()),
    list: mock(() => Promise.resolve([])),
  };

  const mockAccessRuleRegistry = {
    getAccessRules: () => [
      { id: "auth.users.read", description: "List all users" },
      { id: "auth.users.manage", description: "Delete users" },
      { id: "auth.roles.read", description: "Read and list roles" },
    ],
  };

  const router = createAuthRouter(
    mockDb,
    mockRegistry,
    async () => {},
    mockConfigService,
    mockAccessRuleRegistry,
    () => undefined,
  );

  it("getAccessRules returns current user access rules", async () => {
    const context = createMockRpcContext({ user: mockUser });
    const result = await call(router.getMyAccessRules, undefined, { context });
    expect(result.accessRules).toContain("*");
  });

  it("getUsers lists users with roles", async () => {
    const context = createMockRpcContext({ user: mockUser });

    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() =>
        createChain([
          {
            id: "1",
            email: "user1@test.com",
            name: "User 1",
            emailVerified: false,
            invitedPending: true,
          },
        ]),
      ),
    }));
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ userId: "1", roleId: "admin" }])),
    }));

    const result = await call(router.getUsers, undefined, { context });
    expect(result).toHaveLength(1);
    expect(result[0].roles).toContain("admin");
  });

  it("getUsers accepts optional query and limit filters", async () => {
    const context = createMockRpcContext({ user: mockUser });
    const chain = createChain([
      {
        id: "1",
        email: "a@test.com",
        name: "Ann",
        emailVerified: true,
        invitedPending: false,
      },
    ]);
    mockDb.select.mockImplementationOnce(() => ({ from: mock(() => chain) }));
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ userId: "1", roleId: "admin" }])),
    }));

    const result = await call(
      router.getUsers,
      { query: "ann", limit: 5 },
      { context },
    );
    expect(result).toHaveLength(1);
    expect(chain.where).toHaveBeenCalledTimes(1);
    expect(chain.limit).toHaveBeenCalledWith(5);
  });

  it("deleteUser refuses the last administrator", async () => {
    const context = createMockRpcContext({ user: mockUser });
    // Holds the Admin role; nobody else does.
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ userId: "admin-user-id" }])),
    }));
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));

    await expect(
      call(router.deleteUser, { id: "admin-user-id" }, { context }),
    ).rejects.toThrow("last administrator");
  });

  it("deleteUser refuses your own account", async () => {
    const context = createMockRpcContext({ user: mockUser });
    await expect(
      call(router.deleteUser, { id: "test-user" }, { context }),
    ).rejects.toThrow("your own account");
  });

  it("deleteUser: only an administrator may delete an administrator", async () => {
    const context = createMockRpcContext({
      user: {
        type: "user",
        id: "delegate",
        accessRules: [authAccess.users.manage.qualifiedId],
        roles: ["delegates"],
      },
    });
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ roleId: ADMIN_ROLE_ID }])),
    }));
    await expect(
      call(router.deleteUser, { id: "an-admin" }, { context }),
    ).rejects.toThrow("Admin role");
  });

  it("deleteUser cascades to delete related records", async () => {
    const context = createMockRpcContext({ user: mockUser });
    const userId = "user-to-delete";

    // Track which tables had delete called on them
    const deletedTables: unknown[] = [];
    const mockTx: unknown = {
      execute: mock(() => Promise.resolve([])),
      select: mock(() => ({ from: mock(() => createChain([])) })),
      delete: mock((table: unknown) => {
        deletedTables.push(table); // Track table
        return {
          where: mock(() => Promise.resolve()),
        };
      }),
    };

    mockDb.transaction.mockImplementationOnce((cb: (tx: unknown) => unknown) =>
      cb(mockTx),
    );

    await call(router.deleteUser, { id: userId }, { context });

    // Verify transaction was used
    expect(mockDb.transaction).toHaveBeenCalled();

    // Verify all related tables were deleted in order
    expect(deletedTables).toHaveLength(4);
    expect(deletedTables.includes(schema.userRole)).toBe(true);
    expect(deletedTables.includes(schema.session)).toBe(true);
    expect(deletedTables.includes(schema.account)).toBe(true);
    expect(deletedTables.includes(schema.user)).toBe(true);
  });

  it("getRoles returns all roles with accesss", async () => {
    const context = createMockRpcContext({ user: mockUser });
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() =>
        createChain([
          { id: "admin", name: "Admin", isSystem: true, basePreset: "none" },
          { id: "ops", name: "Ops", isSystem: false, basePreset: "none" },
        ]),
      ),
    }));
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() =>
        createChain([{ roleId: "ops", accessRuleId: "users.manage" }]),
      ),
    }));

    const result = await call(router.getRoles, undefined, { context });
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe("admin");
    expect(result[0].kind).toBe("preset");
    expect(result[1].kind).toBe("custom");
    expect(result[1].extraRules).toContain("users.manage");
    expect(result[1].accessRules).toContain("users.manage");
  });

  it("updateUserRoles updates user roles", async () => {
    const context = createMockRpcContext({ user: mockUser });

    const result = await call(
      router.updateUserRoles,
      { userId: "other-user", roles: ["admin"] },
      { context },
    );
    // updateUserRoles returns void, so just check it completed
    expect(result).toBeUndefined();
    expect(mockDb.transaction).toHaveBeenCalled();
  });

  it("updateUserRoles prevents updating own roles", async () => {
    const context = createMockRpcContext({ user: mockUser });

    await expect(
      call(
        router.updateUserRoles,
        { userId: "test-user", roles: ["admin"] },
        { context },
      ),
    ).rejects.toThrow("cannot change your own roles");
  });

  it("getStrategies returns available strategies", async () => {
    const context = createMockRpcContext({ user: mockUser });

    const result = await call(router.getStrategies, undefined, { context });
    expect(result.some((s: any) => s.id === "credential")).toBe(true);
  });

  describe("sign-in method setup data", () => {
    const testHook = mock(async ({ config }: { config: { url: string; password?: string } }) => ({
      ok: true,
      message: `bound ${config.url} with ${config.password}`,
    }));
    const registry = fixtureRegistry({
      strategies: [
        fixtureStrategy({
          id: "ldap",
          label: "LDAP",
          config: new Versioned({
            version: 1,
            schema: z.object({
              url: z.string().min(1),
              password: secret().optional(),
            }),
          }),
          testConnection: testHook,
          setup: ({ baseUrl }) => ({
            urls: [{ id: "callback", label: "Callback", url: `${baseUrl}/cb` }],
          }),
        }),
        ...mockRegistry.list(),
      ],
    });
    const storedConfig: any = {
      ...mockConfigService,
      get: mock(async ({ id }: { id: string }) =>
        id === "ldap" ? { url: "ldap://stored", password: "stored-pw" } : undefined,
      ),
    };
    const setupRouter = createAuthRouter(
      mockDb,
      registry,
      async () => {},
      storedConfig,
      mockAccessRuleRegistry,
      () => undefined,
    );

    it("getStrategies adds the user count (one grouped query), setup URLs and testability", async () => {
      const context = createMockRpcContext({ user: mockUser });
      process.env.BASE_URL = "https://cs.example.com/";
      mockDb.select.mockImplementationOnce(() => ({
        from: mock(() => createChain([{ providerId: "ldap", total: 7 }])),
      }));
      const result = await call(setupRouter.getStrategies, undefined, { context });
      const ldap = result.find((entry) => entry.id === "ldap");
      const credential = result.find((entry) => entry.id === "credential");
      expect(ldap).toMatchObject({
        userCount: 7,
        configured: true,
        testable: true,
        setupUrls: [{ id: "callback", label: "Callback", url: "https://cs.example.com/cb" }],
      });
      expect(credential).toMatchObject({ userCount: 0, testable: false, setupUrls: [] });
    });

    it("getStrategies lists only the secrets that are stored", async () => {
      const context = createMockRpcContext({ user: mockUser });
      mockDb.select.mockImplementationOnce(() => ({ from: mock(() => createChain([])) }));
      const stored = await call(setupRouter.getStrategies, undefined, { context });
      expect(stored.find((entry) => entry.id === "ldap")?.storedSecretFields).toEqual(["password"]);

      // Saved without the optional password: it must not read as stored.
      storedConfig.get.mockImplementation(async ({ id }: { id: string }) =>
        id === "ldap" ? { url: "ldap://stored" } : undefined,
      );
      mockDb.select.mockImplementationOnce(() => ({ from: mock(() => createChain([])) }));
      const unsaved = await call(setupRouter.getStrategies, undefined, { context });
      expect(unsaved.find((entry) => entry.id === "ldap")?.storedSecretFields).toEqual([]);
      storedConfig.get.mockImplementation(async ({ id }: { id: string }) =>
        id === "ldap" ? { url: "ldap://stored", password: "stored-pw" } : undefined,
      );
    });

    it("testStrategy runs the strategy's test on the draft, filling a blank secret from the stored config", async () => {
      const context = createMockRpcContext({ user: mockUser });
      const result = await call(
        setupRouter.testStrategy,
        { id: "ldap", config: { url: "ldap://draft" } },
        { context },
      );
      expect(result).toMatchObject({ ok: true, message: "bound ldap://draft with stored-pw" });
      expect(typeof result.durationMs).toBe("number");
      expect(storedConfig.set).not.toHaveBeenCalled();
    });

    it("testStrategy tests the stored config when no draft is sent", async () => {
      const context = createMockRpcContext({ user: mockUser });
      const result = await call(setupRouter.testStrategy, { id: "ldap" }, { context });
      expect(result.message).toBe("bound ldap://stored with stored-pw");
    });

    it("testStrategy answers NOT_FOUND for an unknown strategy and BAD_REQUEST for one without a test", async () => {
      const context = createMockRpcContext({ user: mockUser });
      await expect(call(setupRouter.testStrategy, { id: "nope" }, { context })).rejects.toThrow();
      await expect(call(setupRouter.testStrategy, { id: "credential" }, { context })).rejects.toThrow(
        "has no connection test",
      );
    });
  });

  it("updateStrategy updates strategy enabled status", async () => {
    const context = createMockRpcContext({ user: mockUser });

    const result = await call(
      router.updateStrategy,
      { id: "credential", enabled: true },
      { context },
    );
    expect(result.success).toBe(true);
    expect(mockConfigService.set).toHaveBeenCalled();
  });

  describe("updateStrategy lockout guard", () => {
    const enabledConfig: any = {
      ...mockConfigService,
      // Every strategy's meta config reads as enabled.
      get: mock(() => Promise.resolve({ enabled: true })),
      set: mock(() => Promise.resolve()),
    };
    const twoStrategies = fixtureRegistry({
      strategies: [
        ...mockRegistry.list(),
        fixtureStrategy({
          id: "github",
          kind: "oauth",
          label: "GitHub",
          oauth: { protocol: "generic", describe: () => ({ clientId: "id" }) },
          clientFlow: undefined,
          config: new Versioned({ version: 1, schema: z.object({}) }),
        }),
      ],
    });
    const guardRouter = createAuthRouter(
      mockDb,
      twoStrategies,
      async () => {},
      enabledConfig,
      mockAccessRuleRegistry,
      () => undefined,
    );
    const adminRowsOnce = (rows: unknown[]) =>
      mockDb.select.mockImplementationOnce(() => ({
        from: mock(() => createChain(rows)),
      }));

    it("refuses to disable password login when no admin connected another method", async () => {
      const context = createMockRpcContext({ user: mockUser });
      adminRowsOnce([{ userId: "admin-1", providerId: "credential" }]);
      await expect(
        call(
          guardRouter.updateStrategy,
          { id: "credential", enabled: false },
          { context },
        ),
      ).rejects.toThrow("No administrator could sign in afterwards");
      expect(enabledConfig.set).not.toHaveBeenCalled();
    });

    it("allows it once an admin connected GitHub", async () => {
      const context = createMockRpcContext({ user: mockUser });
      adminRowsOnce([
        { userId: "admin-1", providerId: "credential" },
        { userId: "admin-1", providerId: "github" },
      ]);
      const result = await call(
        guardRouter.updateStrategy,
        { id: "credential", enabled: false },
        { context },
      );
      expect(result.success).toBe(true);
    });
  });

  it("getRegistrationStatus is off by default", async () => {
    const context = createMockRpcContext({ user: undefined }); // Public endpoint
    const result = await call(router.getRegistrationStatus, undefined, {
      context,
    });
    expect(result.allowRegistration).toBe(false);
  });

  // ==========================================================================
  // SERVICE-TO-SERVICE TESTS
  // ==========================================================================

  const mockServiceUser = {
    type: "service" as const,
    pluginId: "auth-ldap-backend",
  } as any;

  it("findUserByEmail returns user when found", async () => {
    const context = createMockRpcContext({ user: mockServiceUser });

    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ id: "user-123" }])),
    }));

    const result = await call(
      router.findUserByEmail,
      { email: "test@example.com" },
      { context },
    );
    expect(result).toEqual({ id: "user-123" });
  });

  it("findUserByEmail returns undefined when not found", async () => {
    const context = createMockRpcContext({ user: mockServiceUser });

    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));

    const result = await call(
      router.findUserByEmail,
      { email: "nonexistent@example.com" },
      { context },
    );
    expect(result).toBeUndefined();
  });

  it("listUserIdentityFacts pages users, flags placeholder emails and joins the provider account", async () => {
    const context = createMockRpcContext({
      user: { type: "service", pluginId: "notification" } as any,
    });
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() =>
        createChain([
          { id: "a", name: "Ann", email: "ann@corp.example", emailVerified: true },
          { id: "b", name: "Bob", email: "bob@ldap.local", emailVerified: false },
          { id: "c", name: "Cid", email: "cid@corp.example", emailVerified: true },
        ]),
      ),
    }));
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ userId: "b", accountId: "bob-uid" }])),
    }));

    const result = await call(
      router.listUserIdentityFacts,
      { providerId: "ldap", limit: 2 },
      { context },
    );
    expect(result.users).toEqual([
      { id: "a", name: "Ann", email: "ann@corp.example", emailVerified: true, emailIsPlaceholder: false },
      {
        id: "b",
        name: "Bob",
        email: "bob@ldap.local",
        emailVerified: false,
        emailIsPlaceholder: true,
        accountId: "bob-uid",
      },
    ]);
    // A third row came back, so there is a next page after the last id.
    expect(result.nextAfterId).toBe("b");
  });

  it("listUserIdentityFacts refuses services other than notification", async () => {
    const context = createMockRpcContext({ user: mockServiceUser });
    await expect(
      call(router.listUserIdentityFacts, {}, { context }),
    ).rejects.toThrow();
  });

  it("upsertExternalUser creates new user and account", async () => {
    const context = createMockRpcContext({ user: mockServiceUser });
    const insertedValues: Array<Record<string, unknown>> = [];

    mockDb.insert = mock(() => ({
      values: mock((values: Record<string, unknown>) => {
        insertedValues.push(values);
        return createChain();
      }),
    }));

    // Mock no existing (provider, accountId) account
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));
    // Mock no user with that email
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));

    // Mock registration allowed
    mockConfigService.get.mockResolvedValueOnce({ allowRegistration: true });

    const result = await call(
      router.upsertExternalUser,
      {
        email: "ldap-user@example.com",
        name: "LDAP User",
        providerId: "ldap",
        accountId: "ldapuser",
        password: "hashed-password",
      },
      { context },
    );

    expect(signedIn(result).created).toBe(true);
    expect(signedIn(result).userId).toBeDefined();
    expect(mockDb.transaction).toHaveBeenCalled();

    const accountValues = insertedValues.find(
      (values) => values.providerId === "ldap",
    );
    expect(accountValues).toMatchObject({
      issuer: "local:ldap",
      accountId: "ldapuser",
      userId: signedIn(result).userId,
    });
  });

  it("upsertExternalUser updates existing user when autoUpdateUser is true", async () => {
    const context = createMockRpcContext({ user: mockServiceUser });

    // Mock existing account for this provider (identity already bound)
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ userId: "existing-user-id" }])),
    }));
    // Mock the email-verification refresh lookup (already verified)
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ email: "x@example.com", emailVerified: true }])),
    }));

    // Mock update chain
    mockDb.update = mock(() => ({
      set: mock(() => ({
        where: mock(() => Promise.resolve()),
      })),
    }));

    const result = await call(
      router.upsertExternalUser,
      {
        email: "existing@example.com",
        name: "Updated Name",
        providerId: "ldap",
        accountId: "existinguser",
        password: "hashed-password",
        autoUpdateUser: true,
      },
      { context },
    );

    expect(signedIn(result).created).toBe(false);
    expect(signedIn(result).userId).toBe("existing-user-id");
    expect(mockDb.update).toHaveBeenCalled();
  });

  it("createSession calls the internal auth bridge", async () => {
    const context = createMockRpcContext({ user: mockServiceUser });

    // Setup environment variables for the bridge call
    process.env.BASE_URL = "http://localhost:3000";
    process.env.BETTER_AUTH_SECRET = "test-secret";

    const mockResponse = { sessionId: "session-123" };
    const mockHandler = mock(async (_req: Request) => {
      const headers = new Headers();
      headers.append("Set-Cookie", "better-auth.session_token=test-token; Path=/; HttpOnly; Max-Age=604800");
      headers.append("Set-Cookie", "better-auth.session_data=test-data; Path=/; HttpOnly; Max-Age=300");
      return new Response(JSON.stringify(mockResponse), {
        status: 200,
        headers,
      });
    });

    // We need to use a router instance that has access to our mock handler
    const testRouter = createAuthRouter(
      mockDb,
      mockRegistry,
      async () => {},
      mockConfigService,
      mockAccessRuleRegistry,
      () => ({ handler: mockHandler }),
    );

    const result = await call(
      testRouter.createSession,
      {
        userId: "user-123",
      },
      { context },
    );

    expect(result.sessionId).toBe("session-123");
    expect(result.setCookies).toBeArrayOfSize(2);
    expect(result.setCookies[0]).toContain("better-auth.session_token=test-token");
    expect(result.setCookies[1]).toContain("better-auth.session_data=test-data");
    expect(mockHandler).toHaveBeenCalled();

    // Verify the virtual request headers
    const lastCall = mockHandler.mock.calls[0][0] as unknown as Request;
    expect(lastCall.headers.get("Host")).toBe("localhost:3000");
    expect(lastCall.url).toBe("http://localhost:3000/api/auth/internal/trusted-login");

    // Cleanup environment variables
    delete process.env.BASE_URL;
    delete process.env.BETTER_AUTH_SECRET;
  });

  it("upsertExternalUser syncs roles when syncRoles provided for new user", async () => {
    const context = createMockRpcContext({ user: mockServiceUser });

    // Mock no existing (provider, accountId) account
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));
    // Mock no user with that email
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));

    // Mock registration allowed
    mockConfigService.get.mockResolvedValueOnce({ allowRegistration: true });

    // Mock the email-verification refresh lookup (already verified)
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ email: "x@example.com", emailVerified: true }])),
    }));

    // Mock valid roles lookup
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() =>
        createChain([{ id: DEFAULT_ROLE_ID }, { id: "custom-role" }]),
      ),
    }));

    // Mock current roles lookup (empty for new user)
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));

    const result = await call(
      router.upsertExternalUser,
      {
        email: "saml-user@example.com",
        name: "SAML User",
        providerId: "saml",
        accountId: "samluser",
        password: "hashed-password",
        syncRoles: [DEFAULT_ROLE_ID, "custom-role", "invalid-role"],
      },
      { context },
    );

    expect(signedIn(result).created).toBe(true);
    expect(mockDb.insert).toHaveBeenCalled();
  });

  it("upsertExternalUser additively syncs roles for existing user", async () => {
    const context = createMockRpcContext({ user: mockServiceUser });

    // Mock existing account for this provider (identity already bound)
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ userId: "existing-user-id" }])),
    }));
    // Mock the email-verification refresh lookup (already verified)
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ email: "x@example.com", emailVerified: true }])),
    }));

    // Mock update chain
    mockDb.update = mock(() => ({
      set: mock(() => ({
        where: mock(() => Promise.resolve()),
      })),
    }));

    // Mock valid roles lookup
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ id: "new-role" }])),
    }));

    // Mock current roles lookup (user already has existing role)
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ roleId: DEFAULT_ROLE_ID }])),
    }));

    const result = await call(
      router.upsertExternalUser,
      {
        email: "existing@example.com",
        name: "Existing User",
        providerId: "ldap",
        accountId: "existinguser",
        password: "hashed-password",
        autoUpdateUser: true,
        syncRoles: ["new-role"],
      },
      { context },
    );

    expect(signedIn(result).created).toBe(false);
    expect(signedIn(result).userId).toBe("existing-user-id");
    // New role should be added (insert called)
    expect(mockDb.insert).toHaveBeenCalled();
  });

  it("upsertExternalUser ignores invalid role IDs silently", async () => {
    const context = createMockRpcContext({ user: mockServiceUser });

    // Mock no existing (provider, accountId) account
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));
    // Mock no user with that email
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));

    // Mock registration allowed
    mockConfigService.get.mockResolvedValueOnce({ allowRegistration: true });

    // Mock the email-verification refresh lookup (already verified)
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ email: "x@example.com", emailVerified: true }])),
    }));

    // Mock valid roles lookup - none of the provided roles are valid
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])), // No valid roles
    }));

    const result = await call(
      router.upsertExternalUser,
      {
        email: "user@example.com",
        name: "User",
        providerId: "saml",
        accountId: "user123",
        password: "hashed-password",
        syncRoles: ["invalid-role-1", "invalid-role-2"],
      },
      { context },
    );

    // Should still succeed even with all invalid roles
    expect(signedIn(result).created).toBe(true);
    expect(signedIn(result).userId).toBeDefined();
  });

  it("upsertExternalUser does not sync roles when syncRoles not provided", async () => {
    const context = createMockRpcContext({ user: mockServiceUser });

    // Mock no existing (provider, accountId) account
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));
    // Mock no user with that email
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));

    // Mock registration allowed
    mockConfigService.get.mockResolvedValueOnce({ allowRegistration: true });

    // Reset insert mock to track calls
    const insertMock = mock(() => ({
      values: mock(() => createChain()),
    }));
    mockDb.insert = insertMock;

    const result = await call(
      router.upsertExternalUser,
      {
        email: "user@example.com",
        name: "User",
        providerId: "saml",
        accountId: "user123",
        password: "hashed-password",
        // No syncRoles provided
      },
      { context },
    );

    expect(signedIn(result).created).toBe(true);
    // Transaction should be called for user creation, but no role sync
    expect(mockDb.transaction).toHaveBeenCalled();
  });

  it("upsertExternalUser removes managed roles when user leaves directory groups", async () => {
    const context = createMockRpcContext({ user: mockServiceUser });

    // Mock existing account for this provider (identity already bound)
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ userId: "existing-user-id" }])),
    }));
    // Mock the email-verification refresh lookup (already verified)
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ email: "x@example.com", emailVerified: true }])),
    }));

    // Mock update chain (for autoUpdateUser)
    mockDb.update = mock(() => ({
      set: mock(() => ({
        where: mock(() => Promise.resolve()),
      })),
    }));

    // Note: When syncRoles is empty [], we skip the valid roles query
    // So next select is the current roles lookup

    // Mock current roles lookup - user has managed role that should be removed
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() =>
        createChain([
          { roleId: "managed-role-1" }, // Should be removed - managed but not in syncRoles
          { roleId: "manual-role" }, // Should be preserved - not in managedRoleIds
        ]),
      ),
    }));

    // Mock delete
    mockDb.delete = mock(() => ({
      where: mock(() => Promise.resolve()),
    }));

    const result = await call(
      router.upsertExternalUser,
      {
        email: "user@example.com",
        name: "User",
        providerId: "ldap",
        accountId: "user123",
        password: "hashed-password",
        autoUpdateUser: true,
        syncRoles: [], // User no longer has any groups
        managedRoleIds: ["managed-role-1", "managed-role-2"], // Roles controlled by directory
      },
      { context },
    );

    expect(signedIn(result).created).toBe(false);
    // Delete should be called to remove the managed role
    expect(mockDb.delete).toHaveBeenCalled();
  });

  it("upsertExternalUser preserves unmanaged roles during sync", async () => {
    const context = createMockRpcContext({ user: mockServiceUser });

    // Mock existing account for this provider (identity already bound)
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ userId: "existing-user-id" }])),
    }));
    // Mock the email-verification refresh lookup (already verified)
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ email: "x@example.com", emailVerified: true }])),
    }));

    // Mock update chain
    mockDb.update = mock(() => ({
      set: mock(() => ({
        where: mock(() => Promise.resolve()),
      })),
    }));

    // Mock valid sync roles lookup
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ id: "new-managed-role" }])),
    }));

    // Mock current roles - user has both managed and unmanaged roles
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() =>
        createChain([
          { roleId: "old-managed-role" }, // Should be removed - managed but not in syncRoles
          { roleId: "admin-role" }, // Should be preserved - manually assigned, not managed
        ]),
      ),
    }));

    // Mock delete
    const deleteMock = mock(() => ({
      where: mock(() => Promise.resolve()),
    }));
    mockDb.delete = deleteMock;

    const result = await call(
      router.upsertExternalUser,
      {
        email: "user@example.com",
        name: "User",
        providerId: "ldap",
        accountId: "user123",
        password: "hashed-password",
        autoUpdateUser: true,
        syncRoles: ["new-managed-role"],
        managedRoleIds: ["old-managed-role", "new-managed-role"], // Only these are managed
      },
      { context },
    );

    expect(signedIn(result).created).toBe(false);
    // Insert should be called to add new role
    expect(mockDb.insert).toHaveBeenCalled();
    // Delete should be called to remove old-managed-role (but NOT admin-role)
    expect(deleteMock).toHaveBeenCalled();
  });

  // ==========================================================================
  // ADMIN USER CREATION TESTS
  // ==========================================================================

  it("createCredentialUser creates user with valid data", async () => {
    const context = createMockRpcContext({ user: mockUser });
    const insertedValues: Array<Record<string, unknown>> = [];

    mockDb.insert = mock(() => ({
      values: mock((values: Record<string, unknown>) => {
        insertedValues.push(values);
        return createChain();
      }),
    }));

    // Mock credential strategy enabled
    mockConfigService.get.mockResolvedValueOnce({ enabled: true });

    // Mock user not found (empty result for email check)
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));

    const result = await call(
      router.createCredentialUser,
      {
        email: "newuser@example.com",
        name: "New User",
        password: "ValidPass123",
      },
      { context },
    );

    expect(result.userId).toBeDefined();
    expect(mockDb.transaction).toHaveBeenCalled();

    const accountValues = insertedValues.find(
      (values) => values.providerId === "credential",
    );
    expect(accountValues).toMatchObject({
      issuer: "local:credential",
      accountId: result.userId,
      userId: result.userId,
    });
  });

  it("createCredentialUser rejects weak password", async () => {
    const context = createMockRpcContext({ user: mockUser });

    // Weak password - no uppercase
    await expect(
      call(
        router.createCredentialUser,
        {
          email: "test@example.com",
          name: "Test User",
          password: "weakpass1",
        },
        { context },
      ),
    ).rejects.toThrow("uppercase");
  });

  it("createCredentialUser rejects duplicate email", async () => {
    const context = createMockRpcContext({ user: mockUser });

    // Mock credential strategy enabled
    mockConfigService.get.mockResolvedValueOnce({ enabled: true });

    // Mock user already exists
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ id: "existing-user" }])),
    }));

    await expect(
      call(
        router.createCredentialUser,
        {
          email: "existing@example.com",
          name: "Existing User",
          password: "ValidPass123",
        },
        { context },
      ),
    ).rejects.toThrow("already exists");
  });

  it("createCredentialUser rejects when credential strategy disabled", async () => {
    const context = createMockRpcContext({ user: mockUser });

    // Mock credential strategy disabled
    mockConfigService.get.mockResolvedValueOnce({ enabled: false });

    await expect(
      call(
        router.createCredentialUser,
        {
          email: "test@example.com",
          name: "Test User",
          password: "ValidPass123",
        },
        { context },
      ),
    ).rejects.toThrow("not enabled");
  });

  // ==========================================================================
  // ONBOARDING ENDPOINT TESTS
  // ==========================================================================

  it("getOnboardingStatus returns needsOnboarding true when no users exist", async () => {
    const context = createMockRpcContext({ user: undefined });

    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));

    const result = await call(router.getOnboardingStatus, undefined, {
      context,
    });
    expect(result.needsOnboarding).toBe(true);
  });

  it("getOnboardingStatus returns needsOnboarding false when users exist", async () => {
    const context = createMockRpcContext({ user: undefined });

    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ id: "existing-user" }])),
    }));

    const result = await call(router.getOnboardingStatus, undefined, {
      context,
    });
    expect(result.needsOnboarding).toBe(false);
  });

  it("completeOnboarding creates first admin user", async () => {
    const context = createMockRpcContext({ user: undefined });
    const insertedValues: Array<Record<string, unknown>> = [];

    mockDb.insert = mock(() => ({
      values: mock((values: Record<string, unknown>) => {
        insertedValues.push(values);
        return createChain();
      }),
    }));

    // No existing users
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));

    const result = await call(
      router.completeOnboarding,
      {
        name: "Admin User",
        email: "admin@example.com",
        password: "ValidPass123",
      },
      { context },
    );

    expect(result.success).toBe(true);
    expect(mockDb.transaction).toHaveBeenCalled();

    const accountValues = insertedValues.find(
      (values) => values.providerId === "credential",
    );
    const userValues = insertedValues.find((values) => "email" in values);
    expect(accountValues).toMatchObject({
      issuer: "local:credential",
      accountId: userValues?.id,
      userId: userValues?.id,
    });
  });

  it("completeOnboarding rejects when users already exist", async () => {
    const context = createMockRpcContext({ user: undefined });

    // Existing user
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ id: "existing-user" }])),
    }));

    await expect(
      call(
        router.completeOnboarding,
        {
          name: "Admin User",
          email: "admin@example.com",
          password: "ValidPass123",
        },
        { context },
      ),
    ).rejects.toThrow("already set up");
  });

  it("completeOnboarding rejects weak password", async () => {
    const context = createMockRpcContext({ user: undefined });

    // Password is validated BEFORE the transaction/existence check, so no
    // select mock is queued here (queuing one would leak into the next test).
    await expect(
      call(
        router.completeOnboarding,
        {
          name: "Admin User",
          email: "admin@example.com",
          password: "weak",
        },
        { context },
      ),
    ).rejects.toThrow();
  });

  it("completeOnboarding takes the advisory lock and re-checks existence inside the transaction (TOCTOU guard)", async () => {
    const context = createMockRpcContext({ user: undefined });

    const callOrder: string[] = [];
    mockDb.execute.mockImplementationOnce((arg: unknown) => {
      callOrder.push("lock");
      // Sanity: the advisory lock SQL is what runs first inside the txn.
      expect(JSON.stringify(arg)).toContain("pg_advisory_xact_lock");
      return Promise.resolve([]);
    });
    mockDb.select.mockImplementationOnce(() => {
      callOrder.push("existence-check");
      return { from: mock(() => createChain([])) };
    });

    const result = await call(
      router.completeOnboarding,
      {
        name: "Admin User",
        email: "admin@example.com",
        password: "ValidPass123",
      },
      { context },
    );

    expect(result.success).toBe(true);
    expect(mockDb.transaction).toHaveBeenCalled();
    // The lock MUST be acquired before the existence re-check, and both happen
    // inside the transaction (tx === mockDb in the mock).
    expect(callOrder).toEqual(["lock", "existence-check"]);
  });

  it("completeOnboarding rejects a racing second caller whose existence re-check (under lock) now sees a user", async () => {
    const context = createMockRpcContext({ user: undefined });

    // Simulate the post-lock state: by the time this (second) caller acquires
    // the advisory lock, the first caller has committed an admin user, so the
    // re-check inside the locked transaction observes it and rejects.
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ id: "first-admin" }])),
    }));

    await expect(
      call(
        router.completeOnboarding,
        {
          name: "Second Admin",
          email: "second@example.com",
          password: "ValidPass123",
        },
        { context },
      ),
    ).rejects.toThrow("already set up");
  });

  // ==========================================================================
  // USER PROFILE ENDPOINT TESTS
  // ==========================================================================

  it("getCurrentUserProfile returns profile with credential account flag", async () => {
    const context = createMockRpcContext({ user: mockUser });

    // Mock user data
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() =>
        createChain([
          {
            id: "test-user",
            name: "Test",
            email: "test@test.com",
            emailVerified: true,
          },
        ]),
      ),
    }));
    // Mock credential account check
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ providerId: "credential" }])),
    }));

    const result = await call(router.getCurrentUserProfile, undefined, {
      context,
    });
    expect(result.id).toBe("test-user");
    expect(result.hasCredentialAccount).toBe(true);
  });

  it("getCurrentUserProfile returns false for OAuth-only users", async () => {
    const context = createMockRpcContext({ user: mockUser });

    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() =>
        createChain([
          {
            id: "test-user",
            name: "Test",
            email: "test@test.com",
            emailVerified: true,
          },
        ]),
      ),
    }));
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])), // No credential account
    }));

    const result = await call(router.getCurrentUserProfile, undefined, {
      context,
    });
    expect(result.hasCredentialAccount).toBe(false);
  });

  it("getCurrentUserProfile reports email verification and LDAP placeholders", async () => {
    const context = createMockRpcContext({ user: mockUser });
    const profileFor = async (row: { email: string; emailVerified: boolean }) => {
      mockDb.select.mockImplementationOnce(() => ({
        from: mock(() => createChain([{ id: "test-user", name: "Test", ...row }])),
      }));
      mockDb.select.mockImplementationOnce(() => ({
        from: mock(() => createChain([])),
      }));
      return call(router.getCurrentUserProfile, undefined, { context });
    };

    expect(
      await profileFor({ email: "a@example.com", emailVerified: false }),
    ).toMatchObject({ emailVerified: false, emailIsPlaceholder: false });
    expect(
      await profileFor({ email: "jdoe@ldap.local", emailVerified: false }),
    ).toMatchObject({ emailVerified: false, emailIsPlaceholder: true });
  });

  it("updateCurrentUser updates name for any user", async () => {
    const context = createMockRpcContext({ user: mockUser });

    mockDb.update = mock(() => ({
      set: mock(() => ({
        where: mock(() => Promise.resolve()),
      })),
    }));

    await call(router.updateCurrentUser, { name: "New Name" }, { context });

    expect(mockDb.update).toHaveBeenCalled();
  });

  it("updateCurrentUser allows email update for credential users", async () => {
    const context = createMockRpcContext({ user: mockUser });

    // Has credential account
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ providerId: "credential" }])),
    }));
    // No duplicate email
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));

    mockDb.update = mock(() => ({
      set: mock(() => ({
        where: mock(() => Promise.resolve()),
      })),
    }));

    await call(
      router.updateCurrentUser,
      { email: "new@example.com" },
      { context },
    );

    // Updating the email must not rewrite Better Auth's stable account key.
    expect(mockDb.update).toHaveBeenCalledTimes(1);
  });

  it("updateCurrentUser rejects email update for OAuth users", async () => {
    const context = createMockRpcContext({ user: mockUser });

    // No credential account
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])),
    }));

    await expect(
      call(router.updateCurrentUser, { email: "new@example.com" }, { context }),
    ).rejects.toThrow("credential-based accounts");
  });

  // ==========================================================================
  // ROLE CRUD ENDPOINT TESTS
  // ==========================================================================

  it("createCustomRole creates role with access rules", async () => {
    const context = createMockRpcContext({ user: mockUser });

    const result = await call(
      router.createCustomRole,
      {
        name: "Custom Role",
        description: "A custom role",
        basePreset: "none",
        addedCapabilities: [],
        removedCapabilities: [],
        extraRules: ["auth.users.read"],
      },
      { context },
    );

    expect(mockDb.transaction).toHaveBeenCalled();
  });

  it("deleteRole prevents deleting system roles", async () => {
    // Use a user without admin role to properly test system role protection
    const nonAdminUser = {
      type: "user" as const,
      id: "non-admin-user",
      accessRules: ["*"],
      roles: ["users"],
    } as ReturnType<typeof createMockRpcContext>["user"];
    const context = createMockRpcContext({ user: nonAdminUser });

    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ id: ADMIN_ROLE_ID, isSystem: true }])),
    }));

    await expect(call(router.deleteRole, { id: ADMIN_ROLE_ID }, { context })).rejects.toThrow(
      "system role",
    );
  });

  it("deleteRole prevents a non-admin from deleting a role they currently have", async () => {
    // Has the delete capability but NOT the wildcard, so the self-lockout /
    // elevation guard applies.
    const nonAdminWithRole = {
      type: "user" as const,
      id: "non-admin-user",
      accessRules: ["auth.roles.manage"],
      roles: ["custom-role"],
    } as ReturnType<typeof createMockRpcContext>["user"];
    const context = createMockRpcContext({ user: nonAdminWithRole });

    await expect(call(router.deleteRole, { id: "custom-role" }, { context })).rejects.toThrow(
      "currently have",
    );
  });

  it("deleteRole lets a wildcard admin delete a (non-system) role they have", async () => {
    // mockUser holds `*`, so the own-role guard is bypassed (no elevation risk).
    const context = createMockRpcContext({
      user: { ...mockUser, roles: ["custom-role"] },
    });
    // existingRole lookup -> a non-system role, so the delete proceeds.
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ id: "custom-role", isSystem: false }])),
    }));

    await call(router.deleteRole, { id: "custom-role" }, { context });
    expect(mockDb.transaction).toHaveBeenCalled();
  });

  it("getAccessRules returns registry access rules", async () => {
    const context = createMockRpcContext({ user: mockUser });

    const result = await call(router.getAccessRules, undefined, { context });
    expect(
      result.some((r: { id: string }) => r.id === "auth.users.read"),
    ).toBe(true);
  });

  it("updateUserRoles prevents assigning anonymous role", async () => {
    const context = createMockRpcContext({ user: mockUser });

    await expect(
      call(
        router.updateUserRoles,
        { userId: "other-user", roles: [ANONYMOUS_ROLE_ID] },
        { context },
      ),
    ).rejects.toThrow("anonymous");
  });

  // ==========================================================================
  // APPLICATION MANAGEMENT ENDPOINT TESTS
  // ==========================================================================

  it("getApplications returns applications with roles", async () => {
    const context = createMockRpcContext({ user: mockUser });

    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() =>
        createChain([
          {
            id: "app-1",
            name: "Test App",
            description: "Test description",
            createdById: "user-1",
            createdAt: new Date(),
            lastUsedAt: null,
          },
        ]),
      ),
    }));
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() =>
        createChain([{ applicationId: "app-1", roleId: APPLICATIONS_ROLE_ID }]),
      ),
    }));

    const result = await call(router.getApplications, undefined, { context });
    expect(result).toHaveLength(1);
    expect(result[0].roles).toContain(APPLICATIONS_ROLE_ID);
  });

  it("createApplication creates application with secret", async () => {
    const context = createMockRpcContext({ user: mockUser });

    const result = await call(
      router.createApplication,
      { name: "New App", description: "Test application" },
      { context },
    );

    expect(result.application.name).toBe("New App");
    expect(result.secret).toMatch(/^ck_/); // Secret has proper prefix
    expect(mockDb.transaction).toHaveBeenCalled();
  });

  it("deleteApplication handles not found", async () => {
    const context = createMockRpcContext({ user: mockUser });

    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([])), // No application found
    }));

    await expect(
      call(router.deleteApplication, { id: "non-existent-id" }, { context }),
    ).rejects.toThrow("not found");
  });

  it("regenerateApplicationSecret returns new secret", async () => {
    const context = createMockRpcContext({ user: mockUser });

    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain([{ id: "app-1" }])),
    }));

    mockDb.update = mock(() => ({
      set: mock(() => ({
        where: mock(() => Promise.resolve()),
      })),
    }));

    const result = await call(router.regenerateApplicationSecret, { id: "app-1" }, {
      context,
    });

    expect(result.secret).toMatch(/^ck_app-1_/);
    expect(mockDb.update).toHaveBeenCalled();
  });

  // ==========================================================================
  // PUBLIC ENDPOINT TESTS
  // ==========================================================================

  it("getEnabledStrategies returns only enabled strategies", async () => {
    const context = createMockRpcContext({ user: undefined });

    // Mock credential enabled (default)
    mockConfigService.get.mockResolvedValueOnce(undefined); // Uses default

    const result = await call(router.getEnabledStrategies, undefined, {
      context,
    });

    // Should contain the credential strategy
    expect(result.some((s: { id: string }) => s.id === "credential")).toBe(
      true,
    );
  });

  // ==========================================================================
  // SECURITY HARDENING
  // ==========================================================================

  const selectOnce = (rows: unknown[]) =>
    mockDb.select.mockImplementationOnce(() => ({
      from: mock(() => createChain(rows)),
    }));

  describe("upsertExternalUser never links by email", () => {
    const baseInput = {
      email: "victim@example.com",
      name: "Directory User",
      providerId: "saml",
      accountId: "attacker-nameid",
      password: "hashed-password",
    };

    it("HIJACK: an unknown identity asserting an existing user's email gets a link request, not the account", async () => {
      const context = createMockRpcContext({ user: mockServiceUser });
      const inserted: Array<Record<string, unknown>> = [];
      mockDb.insert = mock(() => ({
        values: mock((values: Record<string, unknown>) => {
          inserted.push(values);
          return {
            onConflictDoNothing: mock(() => ({
              returning: mock(() => Promise.resolve([{ id: values.id }])),
            })),
          };
        }),
      }));
      selectOnce([]); // no (provider, accountId) account
      selectOnce([{ id: "victim-user", invitedPending: false }]); // email match
      selectOnce([]); // no existing link request

      const result = await call(router.upsertExternalUser, baseInput, {
        context,
      });
      // No session for anyone: the strategy gets a browser-flow token so the
      // OWNER of the existing account can approve with a code.
      expect(result.outcome).toBe("link-pending");
      if (result.outcome !== "link-pending") throw new Error("unreachable");
      expect(result.linkFlowToken.length).toBeGreaterThan(20);
      // No account row for the victim: only the request (and its flow).
      expect(inserted.some((v) => v.providerId === "saml" && "userId" in v)).toBe(
        false,
      );
      // Only a hash of the flow token is stored.
      const flowRow = inserted.find((v) => "tokenHash" in v);
      expect(flowRow).toBeDefined();
      expect(flowRow?.tokenHash).not.toBe(result.linkFlowToken);
      expect(inserted[0]).toMatchObject({
        providerId: "saml",
        accountId: "attacker-nameid",
        targetUserId: "victim-user",
        status: "pending",
      });
    });

    it("signs in the owner of an exact (provider, accountId) account", async () => {
      const context = createMockRpcContext({ user: mockServiceUser });
      selectOnce([{ userId: "bound-user" }]);

      const result = await call(router.upsertExternalUser, baseInput, {
        context,
      });
      expect(result).toEqual({
        outcome: "signed-in",
        userId: "bound-user",
        created: false,
        linked: false,
      });
    });

    it("links an admin-invited user who never signed in", async () => {
      const context = createMockRpcContext({ user: mockServiceUser });
      const inserted: Array<Record<string, unknown>> = [];
      mockDb.insert = mock(() => ({
        values: mock((values: Record<string, unknown>) => {
          inserted.push(values);
          return createChain();
        }),
      }));
      mockDb.update = mock(() => ({
        set: mock(() => ({ where: mock(() => Promise.resolve()) })),
      }));
      selectOnce([]);
      selectOnce([{ id: "invited-user", invitedPending: true }]);

      const result = await call(router.upsertExternalUser, baseInput, {
        context,
      });
      expect(result).toEqual({
        outcome: "signed-in",
        userId: "invited-user",
        created: false,
        linked: true,
      });
      expect(inserted.find((v) => v.providerId === "saml")).toMatchObject({
        userId: "invited-user",
        accountId: "attacker-nameid",
      });
    });
  });

  describe("upsertExternalUser Connect (link intent)", () => {
    it("H1: a Connect never applies directory role sync or profile updates", async () => {
      const context = createMockRpcContext({ user: mockServiceUser });
      const binding = "b".repeat(43);
      const intentRow = {
        tokenHash: "h",
        userId: "me",
        sessionId: "s1",
        providerId: "saml",
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 60_000),
        bindingHash: await hashLinkIntentToken(binding),
      };
      const originalDelete = mockDb.delete;
      mockDb.delete = mock(() => ({
        where: mock(() => ({
          returning: mock(() => Promise.resolve([intentRow])),
        })),
      }));
      const inserted: Array<Record<string, unknown>> = [];
      mockDb.insert = mock(() => ({
        values: mock((values: Record<string, unknown>) => {
          inserted.push(values);
          return createChain();
        }),
      }));
      const sets: Array<Record<string, unknown>> = [];
      mockDb.update = mock(() => ({
        set: mock((values: Record<string, unknown>) => {
          sets.push(values);
          return { where: mock(() => Promise.resolve()) };
        }),
      }));
      selectOnce([{ id: "s1" }]); // the minting session is alive
      selectOnce([]); // the identity is not linked yet

      try {
        const result = await call(
          router.upsertExternalUser,
          {
            email: "me@corp.example",
            name: "Directory Admin Name",
            providerId: "saml",
            accountId: "victim-nameid",
            password: "hashed-password",
            autoUpdateUser: true,
            syncRoles: ["admin"],
            managedRoleIds: ["admin"],
            linkIntent: { token: "t".repeat(43), binding },
          },
          { context },
        );
        expect(result).toEqual({
          outcome: "signed-in",
          userId: "me",
          created: false,
          linked: true,
        });
      } finally {
        mockDb.delete = originalDelete;
      }
      // The identity is linked to the minting user ...
      expect(inserted.find((v) => v.providerId === "saml")).toMatchObject({
        userId: "me",
        accountId: "victim-nameid",
      });
      // ... but no role was granted and the profile was not renamed.
      expect(inserted.some((v) => "roleId" in v)).toBe(false);
      expect(sets.some((v) => v.name === "Directory Admin Name")).toBe(false);
    });
  });

  describe("updateCurrentUser email verification", () => {
    it("resets emailVerified when the email changes", async () => {
      const context = createMockRpcContext({ user: mockUser });
      selectOnce([{ providerId: "credential" }]); // credential account
      selectOnce([]); // no duplicate email
      selectOnce([{ email: "old@example.com" }]); // stored address
      const sets: Array<Record<string, unknown>> = [];
      mockDb.update = mock(() => ({
        set: mock((values: Record<string, unknown>) => {
          sets.push(values);
          return { where: mock(() => Promise.resolve()) };
        }),
      }));

      await call(
        router.updateCurrentUser,
        { email: "new@example.com" },
        { context },
      );
      expect(sets[0]).toMatchObject({
        email: "new@example.com",
        emailVerified: false,
      });
    });

    it("keeps emailVerified when the same email is re-submitted", async () => {
      const context = createMockRpcContext({ user: mockUser });
      selectOnce([{ providerId: "credential" }]);
      selectOnce([{ id: "test-user" }]); // the caller's own row
      selectOnce([{ email: "same@example.com" }]);
      const sets: Array<Record<string, unknown>> = [];
      mockDb.update = mock(() => ({
        set: mock((values: Record<string, unknown>) => {
          sets.push(values);
          return { where: mock(() => Promise.resolve()) };
        }),
      }));

      await call(
        router.updateCurrentUser,
        { email: "same@example.com" },
        { context },
      );
      expect(sets[0].emailVerified).toBeUndefined();
    });
  });

  describe("role model (capabilities, presets, lockout)", () => {
    it("updateCustomRole refuses a built-in preset", async () => {
      const context = createMockRpcContext({ user: mockUser });
      selectOnce([{ id: "editor", name: "Editor", isSystem: true, basePreset: "none" }]);
      selectOnce([]);
      selectOnce([]);

      await expect(
        call(router.updateCustomRole, { id: "editor", name: "x" }, { context }),
      ).rejects.toThrow("built in");
    });

    it("createCustomRole rejects an invalid draft listing every issue", async () => {
      const context = createMockRpcContext({ user: mockUser });

      const error = await call(
        router.createCustomRole,
        {
          name: "Bad",
          basePreset: "none",
          addedCapabilities: ["nope.cap"],
          removedCapabilities: [],
          extraRules: ["unknown.rule.read"],
        },
        { context },
      ).catch((e: Error) => e);
      expect(String(error)).toContain("addedCapabilities.0");
      expect(String(error)).toContain("extraRules.0");
    });

    it("updateUserRoles refuses to demote the last administrator", async () => {
      const context = createMockRpcContext({ user: mockUser });
      selectOnce([{ userId: "other-user" }]); // holds admin
      selectOnce([]); // nobody else does

      await expect(
        call(router.updateUserRoles, { userId: "other-user", roles: [DEFAULT_ROLE_ID] }, { context }),
      ).rejects.toThrow("last administrator");
    });

    it("updateUserRoles may demote an administrator while another remains", async () => {
      const context = createMockRpcContext({ user: mockUser });
      selectOnce([{ userId: "other-user" }]);
      selectOnce([{ userId: "second-admin" }]);

      await call(
        router.updateUserRoles,
        { userId: "other-user", roles: [DEFAULT_ROLE_ID] },
        { context },
      );
    });
  });

  describe("delegation guard (no privilege escalation)", () => {
    // A rule is qualified by the plugin that owns it, here `auth`.
    const testPlugin = pluginMetadata;
    const usersManage = authAccess.users.manage.qualifiedId;
    const rolesCreate = authAccess.roles.manage.qualifiedId;
    const rolesUpdate = rolesCreate;
    const applicationsRule = authAccess.applications.qualifiedId;
    const delegate = (accessRules: string[]) =>
      ({
        type: "user" as const,
        id: "delegate",
        accessRules,
        roles: ["delegates"],
      }) as any;

    it("updateUserRoles: a delegated user manager cannot assign the admin role", async () => {
      const context = createMockRpcContext({ user: delegate([usersManage]) });
      selectOnce([{ roleId: DEFAULT_ROLE_ID }]); // target's current roles

      await expect(
        call(
          router.updateUserRoles,
          { userId: "other-user", roles: [DEFAULT_ROLE_ID, ADMIN_ROLE_ID] },
          { context },
        ),
      ).rejects.toThrow("do not hold");
    });

    it("updateUserRoles: a delegated user manager cannot assign a role with rules they lack", async () => {
      const context = createMockRpcContext({ user: delegate([usersManage]) });
      selectOnce([]); // target's current roles
      // the role's definition: role row, capabilities, raw rules
      selectOnce([{ id: "ops", basePreset: "none" }]);
      selectOnce([]);
      selectOnce([{ roleId: "ops", accessRuleId: "catalog.system.manage" }]);

      await expect(
        call(
          router.updateUserRoles,
          { userId: "other-user", roles: ["ops"] },
          { context },
        ),
      ).rejects.toThrow("catalog.system.manage");
    });

    it("updateUserRoles: a delegated user manager may assign a role within their own rules", async () => {
      const context = createMockRpcContext({
        user: delegate([usersManage, "catalog.system.read"]),
      });
      selectOnce([]);
      selectOnce([{ id: "viewers", basePreset: "none" }]);
      selectOnce([]);
      selectOnce([{ roleId: "viewers", accessRuleId: "catalog.system.read" }]);

      await call(
        router.updateUserRoles,
        { userId: "other-user", roles: ["viewers"] },
        { context },
      );
    });

    it("updateUserRoles: a delegated user manager cannot remove admin from an admin", async () => {
      const context = createMockRpcContext({ user: delegate([usersManage]) });
      selectOnce([{ roleId: ADMIN_ROLE_ID }, { roleId: DEFAULT_ROLE_ID }]);

      await expect(
        call(
          router.updateUserRoles,
          { userId: "an-admin", roles: [DEFAULT_ROLE_ID] },
          { context },
        ),
      ).rejects.toThrow("Admin role");
    });

    it("updateUserRoles: a * admin is unaffected", async () => {
      const context = createMockRpcContext({ user: mockUser });
      await call(
        router.updateUserRoles,
        { userId: "other-user", roles: [ADMIN_ROLE_ID] },
        { context },
      );
    });

    it("createCustomRole: a delegated role creator cannot grant rules they lack", async () => {
      const context = createMockRpcContext({ user: delegate([rolesCreate]) });
      await expect(
        call(
          router.createCustomRole,
          {
            name: "Escalated",
            basePreset: "none",
            extraRules: ["auth.users.manage"],
          },
          { context },
        ),
      ).rejects.toThrow("do not hold");
    });

    it("createCustomRole: a delegated role creator may grant a subset of their rules", async () => {
      const context = createMockRpcContext({
        user: delegate([rolesCreate, "auth.users.read"]),
      });
      await call(
        router.createCustomRole,
        { name: "Readers", basePreset: "none", extraRules: ["auth.users.read"] },
        { context },
      );
    });

    it("updateCustomRole: a delegated role editor cannot ADD rules they lack", async () => {
      const context = createMockRpcContext({ user: delegate([rolesUpdate]) });
      // role exists, with no capabilities and no rules
      selectOnce([{ id: "ops", name: "Ops", isSystem: false, basePreset: "none" }]);
      selectOnce([]);
      selectOnce([]);

      await expect(
        call(
          router.updateCustomRole,
          {
            id: "ops",
            name: "Ops",
            extraRules: ["auth.users.manage"],
          },
          { context },
        ),
      ).rejects.toThrow("do not hold");
    });

    it("updateCustomRole: a delegated role editor may keep rules already on the role", async () => {
      const context = createMockRpcContext({ user: delegate([rolesUpdate]) });
      selectOnce([{ id: "ops", name: "Ops", isSystem: false, basePreset: "none" }]);
      selectOnce([]);
      selectOnce([{ roleId: "ops", accessRuleId: "auth.users.manage" }]);

      await call(
        router.updateCustomRole,
        {
          id: "ops",
          name: "Ops renamed",
          extraRules: ["auth.users.manage"],
        },
        { context },
      );
    });

    it("regenerateApplicationSecret: a delegated app manager cannot re-key a more powerful app", async () => {
      const context = createMockRpcContext({
        user: delegate([applicationsRule]),
      });
      selectOnce([{ id: "app-1" }]); // application exists
      // resolveApplicationPrincipal (runs inside a scoped transaction):
      selectOnce([{ id: "app-1", name: "Admin app" }]);
      selectOnce([{ roleId: ADMIN_ROLE_ID }]);
      selectOnce([]); // teams

      await expect(
        call(router.regenerateApplicationSecret, { id: "app-1" }, { context }),
      ).rejects.toThrow("do not hold");
    });

    it("updateApplication: a delegated app manager cannot modify a more powerful app", async () => {
      const context = createMockRpcContext({
        user: delegate([applicationsRule]),
      });
      selectOnce([{ id: "app-1" }]);
      selectOnce([{ id: "app-1", name: "Admin app" }]);
      selectOnce([{ roleId: ADMIN_ROLE_ID }]);
      selectOnce([]);

      await expect(
        call(
          router.updateApplication,
          { id: "app-1", name: "renamed" },
          { context },
        ),
      ).rejects.toThrow("do not hold");
    });
  });

  describe("getOwnStrategyConfig", () => {
    it("reports the strategy's enabled flag", async () => {
      const context = createMockRpcContext({
        user: { type: "service", pluginId: "auth-credential" } as any,
      });
      mockConfigService.get.mockResolvedValueOnce({ enabled: true }); // config
      mockConfigService.get.mockResolvedValueOnce({ enabled: false }); // meta

      const result = await call(router.getOwnStrategyConfig, undefined, {
        context,
      });
      expect(result.enabled).toBe(false);
    });
  });

  describe("resolveResourceNames scoping", () => {
    const resolve = mock(async ({ ids }: { ids: string[] }) =>
      new Map(ids.map((id) => [id, { id, name: `name-${id}` }])),
    );
    const scopedRouter = createAuthRouter(
      mockDb,
      mockRegistry,
      async () => {},
      mockConfigService,
      mockAccessRuleRegistry,
      () => undefined,
      undefined,
      {
        get: () =>
          ({ resolve, search: async () => ({ items: [] }) }) as any,
      },
    );

    it("a global teams.read holder resolves every id", async () => {
      const context = createMockRpcContext({ user: mockUser });
      const result = await call(
        scopedRouter.resolveResourceNames,
        { resourceType: "catalog.system", resourceIds: ["a", "b"] },
        { context },
      );
      expect(result.names).toEqual({ a: "name-a", b: "name-b" });
    });

    it("reports ids the owning plugin no longer knows as missing", async () => {
      const knowing = createAuthRouter(
        mockDb,
        mockRegistry,
        async () => {},
        mockConfigService,
        mockAccessRuleRegistry,
        () => undefined,
        undefined,
        {
          get: () =>
            ({
              resolve: async ({ ids }: { ids: string[] }) =>
                new Map(
                  ids
                    .filter((id) => id === "a")
                    .map((id) => [id, { id, name: "A" }]),
                ),
              search: async () => ({ items: [] }),
            }) as any,
        },
      );
      const context = createMockRpcContext({ user: mockUser });
      const result = await call(
        knowing.resolveResourceNames,
        { resourceType: "incident.incident", resourceIds: ["a", "gone"] },
        { context },
      );
      expect(result.names).toEqual({ a: "A" });
      expect(result.missing).toEqual(["gone"]);
    });

    it("says nothing about missing ids when no resolver is registered", async () => {
      const blind = createAuthRouter(
        mockDb,
        mockRegistry,
        async () => {},
        mockConfigService,
        mockAccessRuleRegistry,
        () => undefined,
        undefined,
        { get: () => undefined },
      );
      const context = createMockRpcContext({ user: mockUser });
      const result = await call(
        blind.resolveResourceNames,
        { resourceType: "mystery.thing", resourceIds: ["a"] },
        { context },
      );
      expect(result.missing).toBeUndefined();
    });

    it("a user in no team resolves nothing", async () => {
      const context = createMockRpcContext({
        user: { type: "user", id: "u", accessRules: [], roles: [] } as any,
      });
      selectOnce([]); // member teams
      selectOnce([]); // managed teams
      const result = await call(
        scopedRouter.resolveResourceNames,
        { resourceType: "catalog.system", resourceIds: ["a"] },
        { context },
      );
      expect(result.names).toEqual({});
    });

    it("a team member only resolves ids granted to their team", async () => {
      const context = createMockRpcContext({
        user: { type: "user", id: "u", accessRules: [], roles: [] } as any,
      });
      selectOnce([{ teamId: "team-1" }]); // member teams
      selectOnce([]); // managed teams
      selectOnce([
        {
          objectId: "a",
          relation: "viewer",
          subjectType: "team",
          subjectId: "team-1",
        },
        {
          objectId: "b",
          relation: "viewer",
          subjectType: "team",
          subjectId: "team-2",
        },
      ]);
      const result = await call(
        scopedRouter.resolveResourceNames,
        { resourceType: "catalog.system", resourceIds: ["a", "b"] },
        { context },
      );
      expect(result.names).toEqual({ a: "name-a" });
    });
  });
});
