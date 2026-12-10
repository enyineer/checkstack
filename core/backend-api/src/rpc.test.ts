import { describe, expect, it, mock, beforeEach, type Mock } from "bun:test";
import { call, implement, ORPCError } from "@orpc/server";
import { z } from "zod";
import { autoAuthMiddleware, isServiceAllowedByScope, RpcContext } from "./rpc";
import { createMockRpcContext } from "./test-utils";
import { defineAccessRule, defineResource, proc } from "@checkstack/common";

// =============================================================================
// TEST CONTRACT DEFINITIONS
// =============================================================================

/**
 * Test contracts for different access patterns.
 * All use proc() helper with required operationType.
 */
const testContracts = {
  // Anonymous endpoint - no auth required
  anonymousEndpoint: proc({
    userType: "anonymous",
    operationType: "query",
    access: [],
  }).output(z.object({ message: z.string() })),

  // Public endpoint with global access rules only (no instance access)
  publicGlobalEndpoint: proc({
    userType: "public",
    operationType: "query",
    access: [defineAccessRule({ pluginId: "test-plugin" }, { resource: "resource", level: "read", description: "Test access" })],
  }).output(z.object({ message: z.string() })),

  // Public endpoint with list filtering
  publicListEndpoint: proc({
    userType: "public",
    operationType: "query",
    access: [
      defineResource({ pluginId: "test-plugin" }, "system", { label: "System", levels: {
          read: { description: "View systems", isPublic: true },
          manage: { description: "Manage systems" },
        } }).rules.read,
    ],
    instanceAccess: { listKey: "systems" },
  }).output(
    z.object({
      systems: z.array(z.object({ id: z.string(), name: z.string() })),
    }),
  ),

  // Authenticated endpoint
  authenticatedEndpoint: proc({
    userType: "authenticated",
    operationType: "query",
    access: [],
  }).output(z.object({ message: z.string() })),

  // User-only endpoint
  userOnlyEndpoint: proc({
    userType: "user",
    operationType: "query",
    access: [],
  }).output(z.object({ message: z.string() })),

  // Service-only endpoint
  serviceOnlyEndpoint: proc({
    userType: "service",
    operationType: "query",
    access: [],
  }).output(z.object({ message: z.string() })),

  // Single resource endpoint with idParam
  singleResourceEndpoint: proc({
    userType: "public",
    operationType: "query",
    access: [
      defineResource({ pluginId: "test-plugin" }, "system", { label: "System", levels: {
          read: { description: "View systems", isPublic: true },
          manage: { description: "Manage systems" },
        } }).rules.read,
    ],
    instanceAccess: { idParam: "systemId" },
  })
    .input(z.object({ systemId: z.string() }))
    .output(z.object({ system: z.object({ id: z.string() }).nullable() })),

  // Bulk record endpoint with recordKey (like getBulkSystemHealthStatus)
  recordEndpoint: proc({
    userType: "public",
    operationType: "query",
    access: [
      defineAccessRule({ pluginId: "test-plugin" }, { resource: "bulk", level: "read", description: "Bulk read", isPublic: true }),
    ],
    instanceAccess: { recordKey: "statuses" },
  })
    .input(z.object({ systemIds: z.array(z.string()) }))
    .output(
      z.object({
        statuses: z.record(z.string(), z.object({ status: z.string() })),
      }),
    ),

  // Mutation endpoint
  mutationEndpoint: proc({
    userType: "authenticated",
    operationType: "mutation",
    access: [],
  })
    .input(z.object({ name: z.string() }))
    .output(z.object({ id: z.string() })),

  // Create endpoint with team-ownership (instanceAccess.create)
  createEndpoint: proc({
    userType: "authenticated",
    operationType: "mutation",
    access: [
      defineResource({ pluginId: "test-plugin" }, "system", { label: "System", levels: {
          read: { description: "View systems" },
          manage: { description: "Manage systems" },
        } }).rules.manage,
    ],
    instanceAccess: { create: { teamIdParam: "teamId", idField: "id" } },
  })
    .input(z.object({ name: z.string(), teamId: z.string().optional() }))
    .output(z.object({ id: z.string() })),

  // Create endpoint gated by MANAGE on a parent resource (e.g. incident for systems)
  createWithParentEndpoint: proc({
    userType: "authenticated",
    operationType: "mutation",
    access: [
      defineResource({ pluginId: "test-plugin" }, "incident", { label: "Incident", levels: {
          read: { description: "View" },
          manage: { description: "Manage" },
        } }).rules.manage,
    ],
    instanceAccess: {
      create: {
        idField: "id",
        parent: { resourceType: "catalog.system", idParam: "systemIds" },
      },
    },
  })
    .input(z.object({ systemIds: z.array(z.string()) }))
    .output(z.object({ id: z.string() })),

  // Create endpoint whose create-capability is also satisfied by a `creator`
  // grant on a SIBLING type (e.g. a group creatable by a system creator).
  createWithSiblingEndpoint: proc({
    userType: "authenticated",
    operationType: "mutation",
    access: [
      defineResource({ pluginId: "test-plugin" }, "group", { label: "Group", levels: {
          read: { description: "View" },
          manage: { description: "Manage" },
        } }).rules.manage,
    ],
    instanceAccess: {
      create: {
        teamIdParam: "teamId",
        idField: "id",
        alsoAcceptCreatorOf: ["test.system"],
      },
    },
  })
    .input(z.object({ name: z.string(), teamId: z.string().optional() }))
    .output(z.object({ id: z.string() })),

  // Type-scoped utility endpoint: no instance to scope on, gated by ANY grant of
  // the resource type (or the global rule). READ level.
  typeScopedReadEndpoint: proc({
    userType: "authenticated",
    operationType: "query",
    access: [
      defineResource({ pluginId: "test-plugin" }, "widget", { label: "Widget", levels: {
          read: { description: "View widgets" },
          manage: { description: "Manage widgets" },
        } }).rules.read,
    ],
    instanceAccess: { typeScoped: {} },
  }).output(z.object({ items: z.array(z.string()) })),

  // Type-scoped utility endpoint at MANAGE level (e.g. a sandboxed script test).
  typeScopedManageEndpoint: proc({
    userType: "authenticated",
    operationType: "mutation",
    access: [
      defineResource({ pluginId: "test-plugin" }, "widget", { label: "Widget", levels: {
          read: { description: "View widgets" },
          manage: { description: "Manage widgets" },
        } }).rules.manage,
    ],
    instanceAccess: { typeScoped: { action: "manage" } },
  }).output(z.object({ ok: z.boolean() })),

  // Bulk record endpoint sharing the same access rule as the single-resource
  // endpoint, but declaring `recordKey` scoping at the procedure level. Instance
  // config now lives ONLY on the procedure (rules never carry it), so a bulk and
  // a single endpoint can reuse one access rule with different scoping modes.
  bulkRecordWithOverride: proc({
    userType: "public",
    operationType: "query",
    access: [
      defineResource({ pluginId: "test-plugin" }, "system", { label: "System", levels: {
          read: { description: "View systems", isPublic: true },
          manage: { description: "Manage systems" },
        } }).rules.read,
    ],
    instanceAccess: { recordKey: "statuses" },
  })
    .input(z.object({ systemIds: z.array(z.string()) }))
    .output(
      z.object({
        statuses: z.record(z.string(), z.object({ status: z.string() })),
      }),
    ),

  // Parent-scoped single read: "incidents for a system" — gated by READ access
  // to the PARENT system (catalog.system), not by incident grants.
  parentScopeSingleEndpoint: proc({
    userType: "public",
    operationType: "query",
    access: [defineAccessRule({ pluginId: "test-plugin" }, { resource: "incident", level: "read", description: "View incidents" })],
    instanceAccess: {
      parentScope: {
        resourceType: "catalog.system",
        action: "read",
        idParam: "systemId",
      },
    },
  })
    .input(z.object({ systemId: z.string() }))
    .output(z.object({ incidents: z.array(z.object({ id: z.string() })) })),

  // Bulk-manage WRITE endpoint: pre-partitions input.ids into the caller's
  // manageable subset (echoed back by the handler from context.bulkAccess).
  bulkManageEndpoint: proc({
    userType: "authenticated",
    operationType: "mutation",
    access: [
      defineResource({ pluginId: "test-plugin" }, "system", { label: "System", levels: {
          read: { description: "View systems" },
          manage: { description: "Manage systems" },
        } }).rules.manage,
    ],
    instanceAccess: { bulkManage: { idsParam: "ids" } },
  })
    .input(z.object({ ids: z.array(z.string()).min(1) }))
    .output(
      z.object({
        authorizedIds: z.array(z.string()),
        deniedIds: z.array(z.string()),
      }),
    ),

  // Parent-scoped bulk read: Record<systemId, data>, keys filtered by parent
  // (catalog.system) read access.
  parentScopeRecordEndpoint: proc({
    userType: "public",
    operationType: "query",
    access: [defineAccessRule({ pluginId: "test-plugin" }, { resource: "incident", level: "read", description: "View incidents" })],
    instanceAccess: {
      parentScope: { resourceType: "catalog.system", recordKey: "bySystem" },
    },
  })
    .input(z.object({ systemIds: z.array(z.string()) }))
    .output(
      z.object({ bySystem: z.record(z.string(), z.array(z.string())) }),
    ),
};

// =============================================================================
// TEST IMPLEMENTATIONS
// =============================================================================

const testImplementations = {
  anonymousEndpoint: implement(testContracts.anonymousEndpoint).handler(() => ({
    message: "Hello from anonymous",
  })),

  publicGlobalEndpoint: implement(testContracts.publicGlobalEndpoint).handler(
    () => ({
      message: "Hello from public global",
    }),
  ),

  publicListEndpoint: implement(testContracts.publicListEndpoint).handler(
    () => ({
      systems: [
        { id: "system-1", name: "System 1" },
        { id: "system-2", name: "System 2" },
        { id: "system-3", name: "System 3" },
      ],
    }),
  ),

  authenticatedEndpoint: implement(testContracts.authenticatedEndpoint).handler(
    () => ({
      message: "Hello from authenticated",
    }),
  ),

  userOnlyEndpoint: implement(testContracts.userOnlyEndpoint).handler(() => ({
    message: "Hello from user",
  })),

  serviceOnlyEndpoint: implement(testContracts.serviceOnlyEndpoint).handler(
    () => ({
      message: "Hello from service",
    }),
  ),

  singleResourceEndpoint: implement(
    testContracts.singleResourceEndpoint,
  ).handler(({ input }) => ({
    system: { id: input.systemId },
  })),

  recordEndpoint: implement(testContracts.recordEndpoint).handler(
    ({ input }) => ({
      statuses: Object.fromEntries(
        input.systemIds.map((id) => [id, { status: "ok" }]),
      ),
    }),
  ),

  mutationEndpoint: implement(testContracts.mutationEndpoint).handler(() => ({
    id: "new-id",
  })),

  bulkRecordWithOverride: implement(
    testContracts.bulkRecordWithOverride,
  ).handler(({ input }) => ({
    statuses: Object.fromEntries(
      input.systemIds.map((id) => [id, { status: "ok" }]),
    ),
  })),

  parentScopeSingleEndpoint: implement(
    testContracts.parentScopeSingleEndpoint,
  ).handler(() => ({ incidents: [{ id: "inc-1" }] })),

  parentScopeRecordEndpoint: implement(
    testContracts.parentScopeRecordEndpoint,
  ).handler(({ input }) => ({
    bySystem: Object.fromEntries(input.systemIds.map((id) => [id, ["inc"]])),
  })),

  // The real behavioural test builds this procedure through
  // `.$context<RpcContext>().use(autoAuthMiddleware)` in `build()` below (so the
  // handler sees the middleware-populated `context.bulkAccess`); this shared
  // stub just satisfies the illustrative implementations map.
  bulkManageEndpoint: implement(testContracts.bulkManageEndpoint).handler(
    () => ({ authorizedIds: [], deniedIds: [] }),
  ),
};

// =============================================================================
// TESTS
// =============================================================================

describe("autoAuthMiddleware", () => {
  let mockContext: RpcContext;

  beforeEach(() => {
    mockContext = createMockRpcContext();
  });

  // ---------------------------------------------------------------------------
  // Anonymous Access
  // ---------------------------------------------------------------------------

  describe("anonymous endpoints", () => {
    it("should allow anonymous access without auth", async () => {
      const procedure = implement(testContracts.anonymousEndpoint)
        .$context<RpcContext>()
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ message: "success" }));

      const result = await call(procedure, undefined, {
        context: { ...mockContext, user: undefined },
      });

      expect(result).toEqual({ message: "success" });
    });
  });

  // ---------------------------------------------------------------------------
  // Public Access
  // ---------------------------------------------------------------------------

  describe("public endpoints", () => {
    it("should allow authenticated users with proper access", async () => {
      const procedure = implement(testContracts.publicGlobalEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ message: "success" }));

      const result = await call(procedure, undefined, { context: mockContext });

      expect(result).toEqual({ message: "success" });
    });

    it("should deny authenticated users without proper access", async () => {
      // Set user with no access rules to simulate denied access
      const contextWithNoAccess = {
        ...mockContext,
        user: { type: "user" as const, id: "user-1", accessRules: [] },
      };

      const procedure = implement(testContracts.publicGlobalEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ message: "success" }));

      expect(
        call(procedure, undefined, { context: contextWithNoAccess }),
      ).rejects.toThrow();
    });

    it("should allow anonymous users for public endpoints with correct access", async () => {
      // Mock anonymous access rules to include the required access
      const contextWithAnonymousAccess = {
        ...mockContext,
        user: undefined,
        auth: {
          ...mockContext.auth,
          getAnonymousAccessRules: () =>
            Promise.resolve(["test-plugin.resource.read"]),
        },
      };

      const procedure = implement(testContracts.publicGlobalEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ message: "success" }));

      const result = await call(procedure, undefined, {
        context: contextWithAnonymousAccess,
      });

      expect(result).toEqual({ message: "success" });
    });
  });

  // ---------------------------------------------------------------------------
  // Authenticated Access
  // ---------------------------------------------------------------------------

  describe("authenticated endpoints", () => {
    it("should allow authenticated users", async () => {
      const procedure = implement(testContracts.authenticatedEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ message: "success" }));

      const result = await call(procedure, undefined, { context: mockContext });

      expect(result).toEqual({ message: "success" });
    });

    it("should deny anonymous users", async () => {
      const procedure = implement(testContracts.authenticatedEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ message: "success" }));

      expect(
        call(procedure, undefined, {
          context: { ...mockContext, user: undefined },
        }),
      ).rejects.toThrow("Authentication required");
    });
  });

  // ---------------------------------------------------------------------------
  // User-only Access
  // ---------------------------------------------------------------------------

  describe("user-only endpoints", () => {
    it("should allow frontend users", async () => {
      const procedure = implement(testContracts.userOnlyEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ message: "success" }));

      const result = await call(procedure, undefined, { context: mockContext });

      expect(result).toEqual({ message: "success" });
    });

    it("should deny services", async () => {
      const procedure = implement(testContracts.userOnlyEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ message: "success" }));

      expect(
        call(procedure, undefined, {
          context: {
            ...mockContext,
            user: { type: "service" as const, pluginId: "test-service" },
          },
        }),
      ).rejects.toThrow("This endpoint is for users only");
    });
  });

  // ---------------------------------------------------------------------------
  // Service-only Access
  // ---------------------------------------------------------------------------

  describe("service-only endpoints", () => {
    it("should allow services", async () => {
      const procedure = implement(testContracts.serviceOnlyEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ message: "success" }));

      const result = await call(procedure, undefined, {
        context: {
          ...mockContext,
          user: { type: "service" as const, pluginId: "test-service" },
        },
      });

      expect(result).toEqual({ message: "success" });
    });

    it("should deny frontend users", async () => {
      const procedure = implement(testContracts.serviceOnlyEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ message: "success" }));

      expect(
        call(procedure, undefined, { context: mockContext }),
      ).rejects.toThrow("This endpoint is for services only");
    });
  });

  // ---------------------------------------------------------------------------
  // Instance-level Access (idParam)
  // ---------------------------------------------------------------------------

  describe("single resource endpoints with idParam", () => {
    it("should check instance-level access with idParam", async () => {
      const procedure = implement(testContracts.singleResourceEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(({ input }) => ({ system: { id: input.systemId } }));

      const result = await call(
        procedure,
        { systemId: "test-123" },
        { context: mockContext },
      );

      expect(result).toEqual({ system: { id: "test-123" } });
    });

    it("should deny access when instance check fails", async () => {
      // Set user with no access rules AND mock auth to deny team access
      const contextWithNoAccess = {
        ...mockContext,
        user: { type: "user" as const, id: "user-1", accessRules: [] },
        auth: {
          ...mockContext.auth,
          check: () => Promise.resolve({ hasAccess: false }),
        },
      };

      const procedure = implement(testContracts.singleResourceEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(({ input }) => ({ system: { id: input.systemId } }));

      expect(
        call(
          procedure,
          { systemId: "forbidden-id" },
          { context: contextWithNoAccess },
        ),
      ).rejects.toThrow();
    });

    // Regression tests for anonymous user access to single resources (issue: 403 for public endpoints)
    it("should allow anonymous users with global access to single resource endpoints", async () => {
      // Mock anonymous access rules to include the required access
      const contextWithAnonymousAccess = {
        ...mockContext,
        user: undefined,
        auth: {
          ...mockContext.auth,
          getAnonymousAccessRules: () =>
            Promise.resolve(["test-plugin.system.read"]),
        },
      };

      const procedure = implement(testContracts.singleResourceEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(({ input }) => ({ system: { id: input.systemId } }));

      const result = await call(
        procedure,
        { systemId: "system-123" },
        { context: contextWithAnonymousAccess },
      );

      expect(result).toEqual({ system: { id: "system-123" } });
    });

    it("should deny anonymous users without global access to single resource endpoints", async () => {
      // Mock anonymous access rules to NOT include the required access
      const contextWithoutAnonymousAccess = {
        ...mockContext,
        user: undefined,
        auth: {
          ...mockContext.auth,
          getAnonymousAccessRules: () => Promise.resolve([]),
        },
      };

      const procedure = implement(testContracts.singleResourceEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(({ input }) => ({ system: { id: input.systemId } }));

      expect(
        call(
          procedure,
          { systemId: "system-123" },
          { context: contextWithoutAnonymousAccess },
        ),
      ).rejects.toThrow("Authentication required to access");
    });
  });

  // ---------------------------------------------------------------------------
  // Type-scoped utility endpoints (typeScoped)
  // ---------------------------------------------------------------------------

  describe("type-scoped endpoints", () => {
    it("allows a caller holding the global rule (no S2S call)", async () => {
      const hasAnyTypeGrant = mock().mockResolvedValue({ hasGrant: false });
      const ctx = {
        ...mockContext,
        user: {
          type: "user" as const,
          id: "u1",
          accessRules: ["test-plugin.widget.read"],
        },
        auth: { ...mockContext.auth, hasAnyTypeGrant },
      };
      const procedure = implement(testContracts.typeScopedReadEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ items: ["a"] }));

      const result = await call(procedure, {}, { context: ctx });
      expect(result).toEqual({ items: ["a"] });
      // Global holder must not incur the team-grant lookup.
      expect(hasAnyTypeGrant).not.toHaveBeenCalled();
    });

    it("allows a team-scoped caller with ANY grant of the type (incl. creator)", async () => {
      const hasAnyTypeGrant = mock().mockResolvedValue({ hasGrant: true });
      const ctx = {
        ...mockContext,
        user: { type: "user" as const, id: "u1", accessRules: [] },
        auth: { ...mockContext.auth, hasAnyTypeGrant },
      };
      const procedure = implement(testContracts.typeScopedReadEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ items: ["a"] }));

      const result = await call(procedure, {}, { context: ctx });
      expect(result).toEqual({ items: ["a"] });
      expect(hasAnyTypeGrant).toHaveBeenCalledWith({
        userId: "u1",
        userType: "user",
        objectType: "test-plugin.widget",
        action: "read",
        includeCreator: true,
      });
    });

    it("denies a caller with neither the global rule nor any team grant", async () => {
      const ctx = {
        ...mockContext,
        user: { type: "user" as const, id: "u1", accessRules: [] },
        auth: {
          ...mockContext.auth,
          hasAnyTypeGrant: mock().mockResolvedValue({ hasGrant: false }),
        },
      };
      const procedure = implement(testContracts.typeScopedReadEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ items: ["a"] }));

      expect(call(procedure, {}, { context: ctx })).rejects.toThrow(
        "Missing access",
      );
    });

    it("checks the MANAGE grant for a manage-level typeScoped endpoint", async () => {
      const hasAnyTypeGrant = mock().mockResolvedValue({ hasGrant: true });
      const ctx = {
        ...mockContext,
        user: { type: "user" as const, id: "u1", accessRules: [] },
        auth: { ...mockContext.auth, hasAnyTypeGrant },
      };
      const procedure = implement(testContracts.typeScopedManageEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ ok: true }));

      await call(procedure, {}, { context: ctx });
      expect(hasAnyTypeGrant).toHaveBeenCalledWith({
        userId: "u1",
        userType: "user",
        objectType: "test-plugin.widget",
        action: "manage",
        includeCreator: true,
      });
    });
  });

  // ---------------------------------------------------------------------------
  // List Filtering (listKey)
  // ---------------------------------------------------------------------------

  describe("list endpoints with listKey", () => {
    it("should check global access for list endpoints", async () => {
      const procedure = implement(testContracts.publicListEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({
          systems: [
            { id: "1", name: "System 1" },
            { id: "2", name: "System 2" },
          ],
        }));

      const result = await call(procedure, undefined, { context: mockContext });

      expect(result.systems).toHaveLength(2);
    });
  });

  // ---------------------------------------------------------------------------
  // Record Filtering (recordKey)
  // ---------------------------------------------------------------------------

  describe("record endpoints with recordKey", () => {
    it("should check global access for record endpoints", async () => {
      const procedure = implement(testContracts.recordEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(({ input }) => ({
          statuses: Object.fromEntries(
            input.systemIds.map((id) => [id, { status: "ok" }]),
          ),
        }));

      const result = await call(
        procedure,
        { systemIds: ["sys-1", "sys-2"] },
        { context: mockContext },
      );

      expect(Object.keys(result.statuses)).toHaveLength(2);
    });
  });

  // ---------------------------------------------------------------------------
  // Contract-level instanceAccess Override
  // ---------------------------------------------------------------------------

  describe("instanceAccess override at contract level", () => {
    it("should use contract-level instanceAccess instead of access rule instanceAccess", async () => {
      // This test verifies that bulk endpoints can share the same access rule
      // as single endpoints, using instanceAccess override at contract level
      const contextWithAnonymousAccess = {
        ...mockContext,
        user: undefined,
        auth: {
          ...mockContext.auth,
          getAnonymousAccessRules: () =>
            Promise.resolve(["test-plugin.system.read"]),
        },
      };

      const procedure = implement(testContracts.bulkRecordWithOverride)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(({ input }) => ({
          statuses: Object.fromEntries(
            input.systemIds.map((id) => [id, { status: "ok" }]),
          ),
        }));

      // Should use recordKey filtering (from contract override),
      // not idParam check (from access rule)
      const result = await call(
        procedure,
        { systemIds: ["sys-1", "sys-2"] },
        { context: contextWithAnonymousAccess },
      );

      expect(Object.keys(result.statuses)).toHaveLength(2);
    });

    it("should deny anonymous users without access on override endpoints", async () => {
      const contextWithoutAccess = {
        ...mockContext,
        user: undefined,
        auth: {
          ...mockContext.auth,
          getAnonymousAccessRules: () => Promise.resolve([]),
        },
      };

      const procedure = implement(testContracts.bulkRecordWithOverride)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(({ input }) => ({
          statuses: Object.fromEntries(
            input.systemIds.map((id) => [id, { status: "ok" }]),
          ),
        }));

      // Without access, should return empty record (filtered out)
      const result = await call(
        procedure,
        { systemIds: ["sys-1", "sys-2"] },
        { context: contextWithoutAccess },
      );

      expect(Object.keys(result.statuses)).toHaveLength(0);
    });
  });

  // ---------------------------------------------------------------------------
  // Parent-scoped endpoints (parentScope) — "see X for system S iff you see S"
  // ---------------------------------------------------------------------------

  describe("parent-scoped endpoints (parentScope)", () => {
    it("allows a single parent-scoped read when the caller has global parent access", async () => {
      // default mockContext user holds "*" → global access to catalog.system
      const procedure = implement(testContracts.parentScopeSingleEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ incidents: [{ id: "inc-1" }] }));

      const result = await call(
        procedure,
        { systemId: "sys-1" },
        { context: mockContext },
      );
      expect(result.incidents).toHaveLength(1);
    });

    it("denies when the caller cannot access the parent system", async () => {
      const ctx = {
        ...mockContext,
        // Holds the procedure's own rule, but has no access to the parent.
        user: {
          type: "user" as const,
          id: "u1",
          accessRules: ["test-plugin.incident.read"],
        },
        auth: {
          ...mockContext.auth,
          check: () => Promise.resolve({ hasAccess: false }),
        },
      };
      const procedure = implement(testContracts.parentScopeSingleEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ incidents: [] }));

      expect(
        call(procedure, { systemId: "sys-x" }, { context: ctx }),
      ).rejects.toThrow("Access denied to catalog.system:sys-x");
    });

    it("allows a team-scoped caller via a grant on the parent system", async () => {
      const ctx = {
        ...mockContext,
        user: { type: "user" as const, id: "u1", accessRules: [] },
        auth: {
          ...mockContext.auth,
          check: () => Promise.resolve({ hasAccess: true }),
        },
      };
      const procedure = implement(testContracts.parentScopeSingleEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ incidents: [{ id: "inc-1" }] }));

      const result = await call(
        procedure,
        { systemId: "sys-1" },
        { context: ctx },
      );
      expect(result.incidents).toHaveLength(1);
    });

    it("anonymous: allowed with global parent access, denied without", async () => {
      const procedure = implement(testContracts.parentScopeSingleEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(() => ({ incidents: [{ id: "inc-1" }] }));

      const allow = {
        ...mockContext,
        user: undefined,
        auth: {
          ...mockContext.auth,
          getAnonymousAccessRules: () =>
            Promise.resolve(["catalog.system.read", "test-plugin.incident.read"]),
        },
      };
      const deny = {
        ...mockContext,
        user: undefined,
        auth: {
          ...mockContext.auth,
          getAnonymousAccessRules: () => Promise.resolve([]),
        },
      };

      await expect(
        call(procedure, { systemId: "sys-1" }, { context: allow }),
      ).resolves.toBeDefined();
      await expect(
        call(procedure, { systemId: "sys-1" }, { context: deny }),
      ).rejects.toThrow();
    });

    it("filters bulk record keys by parent (system) access", async () => {
      const ctx = {
        ...mockContext,
        user: { type: "user" as const, id: "u1", accessRules: [] },
        auth: {
          ...mockContext.auth,
          // only sys-1 is accessible
          listAccessibleObjectIds: () => Promise.resolve(["sys-1"]),
          hasAnyTypeGrant: () => Promise.resolve({ hasGrant: true }),
        },
      };
      const procedure = implement(testContracts.parentScopeRecordEndpoint)
        .$context<RpcContext>()
        .use(autoAuthMiddleware)
        .handler(({ input }) => ({
          bySystem: Object.fromEntries(input.systemIds.map((id) => [id, ["inc"]])),
        }));

      const result = await call(
        procedure,
        { systemIds: ["sys-1", "sys-2"] },
        { context: ctx },
      );
      expect(Object.keys(result.bySystem)).toEqual(["sys-1"]);
    });
  });
});

// =============================================================================
// BULK-MANAGE MODE (instanceAccess.bulkManage) — per-id write authorization
// =============================================================================
//
// A bulk WRITE (mass delete / mass resolve) must authorize EACH id against the
// caller's manage grant and never act on an unauthorized id. The `bulkManage`
// mode pre-partitions input[idsParam] into { authorizedIds, deniedIds } BEFORE
// the handler runs and exposes it on context.bulkAccess. These tests prove the
// partition is correct for a global caller, a team-scoped caller, and an S2S
// failure (fail closed).
describe("bulkManage mode (per-id write authorization)", () => {
  let mockContext: RpcContext;

  beforeEach(() => {
    mockContext = createMockRpcContext();
  });

  const build = () =>
    implement(testContracts.bulkManageEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(({ context }) => ({
        authorizedIds: context.bulkAccess?.ids?.authorizedIds ?? [],
        deniedIds: context.bulkAccess?.ids?.deniedIds ?? [],
      }));

  it("authorizes ALL ids for a caller holding the global manage rule", async () => {
    // default mock user holds "*" → global manage.
    const result = await call(
      build(),
      { ids: ["a", "b", "c"] },
      { context: mockContext },
    );
    expect(result.authorizedIds).toEqual(["a", "b", "c"]);
    expect(result.deniedIds).toEqual([]);
  });

  it("authorizes only the granted subset for a team-scoped caller (no global rule) and is NOT rejected by the global gate", async () => {
    const ctx = {
      ...mockContext,
      // A team member with NO global rule — must still reach the handler.
      user: { type: "user" as const, id: "u1", accessRules: [] },
      auth: {
        ...mockContext.auth,
        // Only "a" is grant-covered for this caller.
        listAccessibleObjectIds: () => Promise.resolve(["a"]),
      },
    };
    const result = await call(build(), { ids: ["a", "b"] }, { context: ctx });
    expect(result.authorizedIds).toEqual(["a"]);
    expect(result.deniedIds).toEqual(["b"]);
  });

  it("fails CLOSED (no ids authorized) when the S2S grant lookup throws", async () => {
    const ctx = {
      ...mockContext,
      user: { type: "user" as const, id: "u1", accessRules: [] },
      auth: {
        ...mockContext.auth,
        listAccessibleObjectIds: () => Promise.reject(new Error("s2s down")),
      },
    };
    const result = await call(
      build(),
      { ids: ["a", "b"] },
      { context: ctx },
    );
    expect(result.authorizedIds).toEqual([]);
    expect(result.deniedIds).toEqual(["a", "b"]);
  });

  it("dedupes the input id array before partitioning", async () => {
    const ctx = {
      ...mockContext,
      user: { type: "user" as const, id: "u1", accessRules: [] },
      auth: {
        ...mockContext.auth,
        listAccessibleObjectIds: (p: { objectIds: string[] }) =>
          Promise.resolve(p.objectIds.filter((id) => id === "a")),
      },
    };
    const result = await call(
      build(),
      { ids: ["a", "a", "b", "b"] },
      { context: ctx },
    );
    expect(result.authorizedIds).toEqual(["a"]);
    expect(result.deniedIds).toEqual(["b"]);
  });

  it("denies an anonymous caller (authentication required)", async () => {
    await expect(
      call(
        build(),
        { ids: ["a"] },
        { context: { ...mockContext, user: undefined } },
      ),
    ).rejects.toThrow("Authentication required");
  });
});

// =============================================================================
// G11: MEANINGFUL ERRORS vs SILENT EMPTY (regression anchor)
// =============================================================================
//
// Today the list/record post-filter strips inaccessible items and returns an
// empty array/record with HTTP 200. A caller that is *categorically*
// unauthorized (no global access rule AND no qualifying team grant) is
// therefore indistinguishable from a caller that is legitimately scoped to an
// empty set. This is the bug behind the reported repro: an API-key
// (application) principal whose scope lacks `catalog.system.read` calls
// `listSystems` and receives `{ systems: [] }` at 200 instead of a 403 with a
// useful body.
//
// The fix must:
//   - 403 (FORBIDDEN) with a structured body when the caller is categorically
//     unauthorized (no global rule AND no qualifying grant for the type), and
//   - keep returning 200 (possibly empty) when the caller is legitimately
//     scoped (has global access, OR is in a team that holds a grant for the
//     type), and
//   - NEVER 403 anonymous callers on `userType: "public"` endpoints (status
//     pages must keep rendering an empty list rather than erroring).
//
// `categoricallyUnauthorized` is a property of caller + resourceType, NOT of
// the result count. The middleware learns it from an extended
// `auth.listAccessibleObjectIds` signal (added during implementation). Until
// then, the first test below FAILS — it is the red anchor for the G11 fix.
describe("G11: categorically-unauthorized list calls must 403, not silent empty", () => {
  let mockContext: RpcContext;

  beforeEach(() => {
    mockContext = createMockRpcContext();
  });

  it("FAILING ANCHOR: an application/API-key with no global access and no team grants gets 403, not an empty 200", async () => {
    const contextNoAccessNoGrants = {
      ...mockContext,
      // API-key principal whose scope lacks the required `system.read` rule.
      user: {
        type: "application" as const,
        id: "app-1",
        name: "ci-key",
        accessRules: [],
      },
      auth: {
        ...mockContext.auth,
        // No global rule + no qualifying team grant => categorically
        // unauthorized: the empty filter result must become a 403, not a 200.
        listAccessibleObjectIds: () => Promise.resolve([] as string[]),
        hasAnyTypeGrant: () => Promise.resolve({ hasGrant: false }),
      },
    };

    const procedure = implement(testContracts.publicListEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({
        systems: [
          { id: "system-1", name: "System 1" },
          { id: "system-2", name: "System 2" },
        ],
      }));

    // DESIRED: a meaningful 403, NOT a silent `{ systems: [] }` at 200.
    // CURRENT behavior returns `{ systems: [] }` => this rejects-assertion
    // fails today, anchoring the fix.
    expect(
      call(procedure, undefined, { context: contextNoAccessNoGrants }),
    ).rejects.toThrow(/forbidden|not authorized|access/i);
  });

  it("GUARD: keeps returning 200 with the accessible subset when the caller is legitimately scoped (partial access)", async () => {
    const contextPartialScope = {
      ...mockContext,
      user: {
        type: "application" as const,
        id: "app-1",
        name: "scoped-key",
        accessRules: [],
      },
      auth: {
        ...mockContext.auth,
        // Non-empty subset => the caller demonstrably has access to something,
        // so this is legitimate partial scope, never a 403.
        listAccessibleObjectIds: () => Promise.resolve(["system-1"]),
      },
    };

    const procedure = implement(testContracts.publicListEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({
        systems: [
          { id: "system-1", name: "System 1" },
          { id: "system-2", name: "System 2" },
        ],
      }));

    const result = await call(procedure, undefined, {
      context: contextPartialScope,
    });

    expect(result.systems).toEqual([{ id: "system-1", name: "System 1" }]);
  });

  it("GUARD: never 403s anonymous callers on public list endpoints (status pages keep rendering an empty list)", async () => {
    const contextAnonymousNoAccess = {
      ...mockContext,
      user: undefined,
      auth: {
        ...mockContext.auth,
        getAnonymousAccessRules: () => Promise.resolve([] as string[]),
      },
    };

    const procedure = implement(testContracts.publicListEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({
        systems: [{ id: "system-1", name: "System 1" }],
      }));

    const result = await call(procedure, undefined, {
      context: contextAnonymousNoAccess,
    });

    expect(result.systems).toEqual([]);
  });
});

// =============================================================================
// CREATE-MODE TEAM OWNERSHIP (instanceAccess.create)
// =============================================================================

describe("create-mode team ownership", () => {
  let mockContext: RpcContext;

  beforeEach(() => {
    mockContext = createMockRpcContext();
  });

  const buildCreate = () =>
    implement(testContracts.createEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({ id: "new-1" }));

  it("authorizes the create via auth and writes the owning-team grant for the created id", async () => {
    const setOwner = mock(() => Promise.resolve());
    const ctx = {
      ...mockContext,
      // A team member without global manage.
      user: { type: "user" as const, id: "u1", accessRules: [] },
      auth: {
        ...mockContext.auth,
        authorizeCreate: () =>
          Promise.resolve({ ownerTeamId: "team-1", isPrivate: true }),
        setOwner,
      },
    };

    const result = await call(
      buildCreate(),
      { name: "x", teamId: "team-1" },
      { context: ctx },
    );

    expect(result).toEqual({ id: "new-1" });
    expect(setOwner).toHaveBeenCalledWith({
      objectType: "test-plugin.system",
      objectId: "new-1",
      teamId: "team-1",
      isPrivate: true,
    });
  });

  it("writes no owner grant when the create resolves to a global resource (ownerTeamId null)", async () => {
    const setOwner = mock(() => Promise.resolve());
    const ctx = {
      ...mockContext,
      // Global-manage admin.
      user: { type: "user" as const, id: "admin", accessRules: ["*"] },
      auth: {
        ...mockContext.auth,
        authorizeCreate: () =>
          Promise.resolve({ ownerTeamId: null, isPrivate: false }),
        setOwner,
      },
    };

    const result = await call(buildCreate(), { name: "x" }, { context: ctx });

    expect(result).toEqual({ id: "new-1" });
    expect(setOwner).not.toHaveBeenCalled();
  });

  it("parent-gated: a caller who can manage the referenced systems may create (no per-type capability needed)", async () => {
    let handlerRan = false;
    const procedure = implement(testContracts.createWithParentEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => {
        handlerRan = true;
        return { id: "inc-1" };
      });

    const ctx = {
      ...mockContext,
      // No global manage and no create-capability for the type.
      user: { type: "user" as const, id: "u1", accessRules: [] },
      auth: {
        ...mockContext.auth,
        // Caller CAN manage the referenced system.
        check: () => Promise.resolve({ hasAccess: true }),
        // Without the parent gate this would reject; assert the gate is what authorizes.
        authorizeCreate: (p: { alreadyAuthorized?: boolean }) =>
          p.alreadyAuthorized
            ? Promise.resolve({ ownerTeamId: null, isPrivate: false })
            : Promise.reject(
                new ORPCError("FORBIDDEN", { message: "no capability" }),
              ),
      },
    };

    const result = await call(
      procedure,
      { systemIds: ["sys-1"] },
      { context: ctx },
    );
    expect(result).toEqual({ id: "inc-1" });
    expect(handlerRan).toBe(true);
  });

  it("parent-gated: a caller who cannot manage the referenced systems is rejected", async () => {
    let handlerRan = false;
    const procedure = implement(testContracts.createWithParentEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => {
        handlerRan = true;
        return { id: "inc-1" };
      });

    const ctx = {
      ...mockContext,
      user: { type: "user" as const, id: "u1", accessRules: [] },
      auth: {
        ...mockContext.auth,
        // Caller CANNOT manage the referenced system => parent gate fails.
        check: () => Promise.resolve({ hasAccess: false }),
        authorizeCreate: (p: { alreadyAuthorized?: boolean }) =>
          p.alreadyAuthorized
            ? Promise.resolve({ ownerTeamId: null, isPrivate: false })
            : Promise.reject(
                new ORPCError("FORBIDDEN", { message: "no capability" }),
              ),
      },
    };

    await expect(
      call(procedure, { systemIds: ["sys-1"] }, { context: ctx }),
    ).rejects.toThrow();
    expect(handlerRan).toBe(false);
  });

  it("sibling-gated: a caller holding a creator grant on the sibling type may create (no per-type capability needed)", async () => {
    let handlerRan = false;
    const hasCreateCapability = mock(
      (p: { objectType: string }) =>
        // Caller is a creator of test.system, not test.group.
        Promise.resolve({ hasCapability: p.objectType === "test.system" }),
    );
    const procedure = implement(testContracts.createWithSiblingEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => {
        handlerRan = true;
        return { id: "grp-1" };
      });

    const ctx = {
      ...mockContext,
      // No global manage and no create-capability for the group type itself.
      user: { type: "user" as const, id: "u1", accessRules: [] },
      auth: {
        ...mockContext.auth,
        hasCreateCapability,
        // Without the sibling gate this would reject; assert the gate authorizes.
        authorizeCreate: (p: { alreadyAuthorized?: boolean }) =>
          p.alreadyAuthorized
            ? Promise.resolve({ ownerTeamId: "team-1", isPrivate: false })
            : Promise.reject(
                new ORPCError("FORBIDDEN", { message: "no capability" }),
              ),
      },
    };

    const result = await call(
      procedure,
      { name: "Payments", teamId: "team-1" },
      { context: ctx },
    );
    expect(result).toEqual({ id: "grp-1" });
    expect(handlerRan).toBe(true);
    expect(hasCreateCapability).toHaveBeenCalledWith({
      userId: "u1",
      userType: "user",
      objectType: "test.system",
    });
  });

  it("sibling-gated: a caller lacking the sibling creator grant is rejected", async () => {
    let handlerRan = false;
    const procedure = implement(testContracts.createWithSiblingEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => {
        handlerRan = true;
        return { id: "grp-1" };
      });

    const ctx = {
      ...mockContext,
      user: { type: "user" as const, id: "u1", accessRules: [] },
      auth: {
        ...mockContext.auth,
        // No creator grant on any sibling type.
        hasCreateCapability: () => Promise.resolve({ hasCapability: false }),
        authorizeCreate: (p: { alreadyAuthorized?: boolean }) =>
          p.alreadyAuthorized
            ? Promise.resolve({ ownerTeamId: "team-1", isPrivate: false })
            : Promise.reject(
                new ORPCError("FORBIDDEN", { message: "no capability" }),
              ),
      },
    };

    await expect(
      call(procedure, { name: "Payments" }, { context: ctx }),
    ).rejects.toThrow();
    expect(handlerRan).toBe(false);
  });

  it("sibling-gated: a global-manage holder skips the sibling check entirely", async () => {
    const hasCreateCapability = mock(() =>
      Promise.resolve({ hasCapability: false }),
    );
    const procedure = implement(testContracts.createWithSiblingEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({ id: "grp-1" }));

    const ctx = {
      ...mockContext,
      // Global wildcard: hasGlobalManage is true, so the sibling gate is skipped.
      user: { type: "user" as const, id: "admin", accessRules: ["*"] },
      auth: {
        ...mockContext.auth,
        hasCreateCapability,
        authorizeCreate: () =>
          Promise.resolve({ ownerTeamId: null, isPrivate: false }),
      },
    };

    const result = await call(procedure, { name: "x" }, { context: ctx });
    expect(result).toEqual({ id: "grp-1" });
    expect(hasCreateCapability).not.toHaveBeenCalled();
  });

  it("rejects the create (and never runs the handler) when authorization is denied", async () => {
    let handlerRan = false;
    const procedure = implement(testContracts.createEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => {
        handlerRan = true;
        return { id: "new-1" };
      });

    const ctx = {
      ...mockContext,
      user: { type: "user" as const, id: "u1", accessRules: [] },
      auth: {
        ...mockContext.auth,
        authorizeCreate: () =>
          Promise.reject(new ORPCError("FORBIDDEN", { message: "denied" })),
      },
    };

    await expect(
      call(procedure, { name: "x" }, { context: ctx }),
    ).rejects.toThrow();
    expect(handlerRan).toBe(false);
  });
});

// =============================================================================
// ANONYMOUS PRIVACY: team-private objects are hidden from anonymous callers
// even when the anonymous role holds the global read rule.
// =============================================================================

describe("autoAuthMiddleware - anonymous privacy filtering", () => {
  let mockContext: RpcContext;

  beforeEach(() => {
    mockContext = createMockRpcContext();
  });

  /** Anonymous context whose role holds `rules`; `privateIds` are private. */
  const anonymous = ({
    rules,
    privateIds,
    filterPublicObjectIds,
  }: {
    rules: string[];
    privateIds: string[];
    filterPublicObjectIds?: RpcContext["auth"]["filterPublicObjectIds"];
  }): RpcContext => ({
    ...mockContext,
    user: undefined,
    auth: {
      ...mockContext.auth,
      getAnonymousAccessRules: () => Promise.resolve(rules),
      filterPublicObjectIds:
        filterPublicObjectIds ??
        (({ objectIds }) =>
          Promise.resolve(objectIds.filter((id) => !privateIds.includes(id)))),
    },
  });

  it("listKey: anonymous sees public objects but not private ones", async () => {
    const calls: Array<{ objectType: string; objectIds: string[] }> = [];
    const ctx = anonymous({
      rules: ["test-plugin.system.read"],
      privateIds: ["sys-private"],
    });
    const base = ctx.auth.filterPublicObjectIds;
    ctx.auth = {
      ...ctx.auth,
      filterPublicObjectIds: (p) => {
        calls.push(p);
        return base(p);
      },
    };
    const procedure = implement(testContracts.publicListEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({
        systems: [
          { id: "sys-public", name: "Public" },
          { id: "sys-private", name: "Private" },
        ],
      }));

    const result = await call(procedure, undefined, { context: ctx });
    expect(result.systems.map((s) => s.id)).toEqual(["sys-public"]);
    expect(calls).toEqual([
      {
        objectType: "test-plugin.system",
        objectIds: ["sys-public", "sys-private"],
      },
    ]);
  });

  it("listKey: anonymous without the rule still sees nothing", async () => {
    const procedure = implement(testContracts.publicListEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({ systems: [{ id: "sys-public", name: "Public" }] }));

    const result = await call(procedure, undefined, {
      context: anonymous({ rules: [], privateIds: [] }),
    });
    expect(result.systems).toEqual([]);
  });

  it("listKey: fails closed when the privacy lookup errors", async () => {
    const procedure = implement(testContracts.publicListEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({ systems: [{ id: "sys-public", name: "Public" }] }));

    const result = await call(procedure, undefined, {
      context: anonymous({
        rules: ["test-plugin.system.read"],
        privateIds: [],
        filterPublicObjectIds: () => Promise.reject(new Error("down")),
      }),
    });
    expect(result.systems).toEqual([]);
  });

  it("listKey: authenticated global-rule holders are unaffected (no privacy call)", async () => {
    let privacyCalls = 0;
    const ctx: RpcContext = {
      ...mockContext,
      auth: {
        ...mockContext.auth,
        filterPublicObjectIds: ({ objectIds }) => {
          privacyCalls++;
          return Promise.resolve(objectIds);
        },
      },
    };
    const procedure = implement(testContracts.publicListEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({ systems: [{ id: "sys-1", name: "One" }] }));

    const result = await call(procedure, undefined, { context: ctx });
    expect(result.systems).toHaveLength(1);
    expect(privacyCalls).toBe(0);
  });

  it("recordKey: anonymous record keys drop private objects", async () => {
    const procedure = implement(testContracts.bulkRecordWithOverride)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(({ input }) => ({
        statuses: Object.fromEntries(
          input.systemIds.map((id) => [id, { status: "ok" }]),
        ),
      }));

    const result = await call(
      procedure,
      { systemIds: ["sys-public", "sys-private"] },
      {
        context: anonymous({
          rules: ["test-plugin.system.read"],
          privateIds: ["sys-private"],
        }),
      },
    );
    expect(Object.keys(result.statuses)).toEqual(["sys-public"]);
  });

  it("idParam: anonymous may read a public object but not a private one", async () => {
    const procedure = implement(testContracts.singleResourceEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(({ input }) => ({ system: { id: input.systemId } }));
    const ctx = anonymous({
      rules: ["test-plugin.system.read"],
      privateIds: ["sys-private"],
    });

    await expect(
      call(procedure, { systemId: "sys-public" }, { context: ctx }),
    ).resolves.toEqual({ system: { id: "sys-public" } });
    await expect(
      call(procedure, { systemId: "sys-private" }, { context: ctx }),
    ).rejects.toThrow("Authentication required to access");
  });

  it("parentScope idParam: a private parent is denied to anonymous", async () => {
    const procedure = implement(testContracts.parentScopeSingleEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({ incidents: [{ id: "inc-1" }] }));
    const ctx = anonymous({
      rules: ["catalog.system.read", "test-plugin.incident.read"],
      privateIds: ["sys-private"],
    });

    await expect(
      call(procedure, { systemId: "sys-public" }, { context: ctx }),
    ).resolves.toBeDefined();
    await expect(
      call(procedure, { systemId: "sys-private" }, { context: ctx }),
    ).rejects.toThrow();
  });

  it("parentScope recordKey: private parents are stripped for anonymous", async () => {
    const procedure = implement(testContracts.parentScopeRecordEndpoint)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(({ input }) => ({
        bySystem: Object.fromEntries(input.systemIds.map((id) => [id, ["x"]])),
      }));

    const result = await call(
      procedure,
      { systemIds: ["sys-public", "sys-private"] },
      {
        context: anonymous({
          rules: ["catalog.system.read", "test-plugin.incident.read"],
          privateIds: ["sys-private"],
        }),
      },
    );
    expect(Object.keys(result.bySystem)).toEqual(["sys-public"]);
  });
});

describe("isServiceAllowedByScope", () => {
  it("admits every service when the procedure declares no scope", () => {
    expect(
      isServiceAllowedByScope({ pluginId: "anything", serviceScope: undefined }),
    ).toBe(true);
    expect(isServiceAllowedByScope({ pluginId: "anything", serviceScope: [] })).toBe(
      true,
    );
  });

  it("matches exact plugin ids", () => {
    const serviceScope = ["catalog", "notification"];
    expect(isServiceAllowedByScope({ pluginId: "notification", serviceScope })).toBe(
      true,
    );
    expect(isServiceAllowedByScope({ pluginId: "notifications", serviceScope })).toBe(
      false,
    );
  });

  it("treats a trailing * as a prefix match", () => {
    const serviceScope = ["auth-*"];
    expect(isServiceAllowedByScope({ pluginId: "auth-ldap", serviceScope })).toBe(true);
    expect(isServiceAllowedByScope({ pluginId: "catalog", serviceScope })).toBe(false);
  });
});
