import { describe, it, expect, mock, beforeEach, afterAll } from "bun:test";
import { AuthAccessApi } from "./lib/AuthAccessApi";
import { defineResource, foreignResourceType, type AccessRule, type InstanceAccess, type ProcedureWithMeta } from "@checkstack/common";
import { useAccessRules } from "./hooks/useAccessRules";
import * as realUseAccessRules from "./hooks/useAccessRules";
import * as realFrontendApi from "@checkstack/frontend-api";
import * as realUseGatePrincipal from "./hooks/useGatePrincipal";
import { useTeamGrants } from "./hooks/useTeamGrants";

// Snapshot the real hook module before mocking; restore it in afterAll so the
// stub does not leak into later auth-frontend suites (mock.module is
// process-global and mock.restore() does not undo it).
const realUseAccessRulesModule = { ...realUseAccessRules };
const realFrontendApiModule = { ...realFrontendApi };
const realUseGatePrincipalModule = { ...realUseGatePrincipal };

// The real useGatePrincipal memoizes with React's useMemo, which needs a
// component render; these tests call the hooks bare, so a memo-free copy of
// the same composition stands in (same two queries, same loading rule).
mock.module("./hooks/useGatePrincipal", () => ({
  useGatePrincipal: () => {
    const { accessRules, isAuthenticated, isInAnyTeam, managesAnyTeam, loading } =
      useAccessRules();
    const { grants, loading: grantsLoading } = useTeamGrants({ enabled: isAuthenticated });
    return {
      loading: loading || (isAuthenticated && grantsLoading),
      principal: {
        isAuthenticated,
        accessRules,
        isInAnyTeam,
        managesAnyTeam,
        teamGrants: grants,
      },
    };
  },
}));

// Mock the useAccessRules hook
mock.module("./hooks/useAccessRules", () => ({
  useAccessRules: mock(),
}));

// Controllable results for the auth RPC client used by the create/resource
// capability hooks. Each test sets these before invoking the hook.
let canCreateQueryResult: {
  data?: { allowed: boolean };
  isLoading: boolean;
} = { data: undefined, isLoading: false };
let accessibleQueryResult: {
  data?: { accessibleIds: string[] };
  isLoading: boolean;
} = { data: undefined, isLoading: false };
/** A team holding every level on `types` (an Owner that may also create them). */
const everyLevelOn = (types: string[]): TeamGrantAnswer => ({
  read: types,
  operate: types,
  manage: types,
  create: types,
});
type TeamGrantAnswer = Record<"read" | "operate" | "manage" | "create", string[]>;
let teamGrantsQueryResult: {
  data?: TeamGrantAnswer;
  isLoading: boolean;
} = { data: undefined, isLoading: false };

// The `enabled` option each capability hook last passed to its query — lets
// tests assert an authenticated-only RPC would NOT be fired (e.g. for
// anonymous callers, where it could only 401).
let lastCanCreateQueryEnabled: boolean | undefined;
let lastAccessibleQueryEnabled: boolean | undefined;
let lastTeamGrantsQueryEnabled: boolean | undefined;
let accessibleTypesQueryResult: {
  data?: { types: string[] };
  isLoading: boolean;
} = { data: undefined, isLoading: false };
let lastAccessibleTypesQueryInput: unknown;

// Override only `usePluginClient` so `useProcedureAccess` / `useResourceAccess`
// read from controllable query stubs; everything else stays real.
mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  usePluginClient: () => ({
    canCreate: {
      useAccessFactQuery: (_input: unknown, options?: { enabled?: boolean }) => {
        lastCanCreateQueryEnabled = options?.enabled;
        return canCreateQueryResult;
      },
    },
    listMyAccessibleResources: {
      useAccessFactQuery: (_input: unknown, options?: { enabled?: boolean }) => {
        lastAccessibleQueryEnabled = options?.enabled;
        return accessibleQueryResult;
      },
    },
    myTeamGrantTypes: {
      useAccessFactQuery: (_input: unknown, options?: { enabled?: boolean }) => {
        lastTeamGrantsQueryEnabled = options?.enabled;
        return teamGrantsQueryResult;
      },
    },
    myAccessibleTypes: {
      useAccessFactQuery: (input: unknown) => {
        lastAccessibleTypesQueryInput = input;
        return accessibleTypesQueryResult;
      },
    },
  }),
}));

afterAll(() => {
  mock.module("./hooks/useAccessRules", () => realUseAccessRulesModule);
  mock.module("./hooks/useGatePrincipal", () => realUseGatePrincipalModule);
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

// Test access rule objects
const testReadAccess: AccessRule = {
  id: "test.read",
  qualifiedId: "test.test.read",
  resource: "test",
  resourceLabel: "Test resource",
  resourceLabelPlural: "Test resources",
  level: "read",
  description: "Test read access",
  pluginId: "test",
};

const testManageAccess: AccessRule = {
  id: "test.manage",
  qualifiedId: "test.test.manage",
  resource: "test",
  resourceLabel: "Test resource",
  resourceLabelPlural: "Test resources",
  level: "manage",
  description: "Test manage access",
  pluginId: "test",
};

const otherAccess: AccessRule = {
  id: "other.read",
  qualifiedId: "other.other.read",
  resource: "other",
  resourceLabel: "Test resource",
  resourceLabelPlural: "Test resources",
  level: "read",
  description: "Other read access",
  pluginId: "other",
};

// Typed resource-type constants for the capability hooks (no raw strings).
const TEST_TYPE = defineResource({ plugin: { pluginId: "test" }, id: "test", label: "Test", labelPlural: "Tests", levels: { read: { description: "read" }, manage: { description: "manage" } } }).type;
const CATALOG_SYSTEM_TYPE = defineResource({ plugin: { pluginId: "catalog" }, id: "system", label: "System", labelPlural: "Systems", levels: { read: { description: "read" }, manage: { description: "manage" } } }).type;

/**
 * Build a contract-procedure stand-in gated on `testManageAccess` with the given
 * `instanceAccess`, so `useProcedureAccess` derives the gate from it exactly as
 * it would from a real contract procedure.
 */
function proc(instanceAccess: InstanceAccess): ProcedureWithMeta {
  return {
    "~orpc": {
      meta: {
        userType: "authenticated",
        operationType: "mutation",
        access: [testManageAccess],
        instanceAccess,
      },
    },
  };
}

describe("AuthAccessApi", () => {
  let accessApi: AuthAccessApi;

  beforeEach(() => {
    accessApi = new AuthAccessApi();
  });

  it("should return true if user has the access rule", () => {
    (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
      accessRules: ["test.test.read"],
      loading: false,
    });

    expect(accessApi.useAccess(testReadAccess)).toEqual({
      loading: false,
      allowed: true,
    });
  });

  it("should return false if user is missing the access rule", () => {
    (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
      accessRules: ["other.other.read"],
      loading: false,
    });

    expect(accessApi.useAccess(testReadAccess)).toEqual({
      loading: false,
      allowed: false,
    });
  });

  it("should return false if no session data (no access rules)", () => {
    (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
      accessRules: [],
      loading: false,
    });

    expect(accessApi.useAccess(testReadAccess)).toEqual({
      loading: false,
      allowed: false,
    });
  });

  it("should return false if no user access rules (empty array)", () => {
    (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
      accessRules: [],
      loading: false,
    });

    expect(accessApi.useAccess(testReadAccess)).toEqual({
      loading: false,
      allowed: false,
    });
  });

  it("should return true if user has the wildcard access rule", () => {
    (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
      accessRules: ["*"],
      loading: false,
    });

    expect(accessApi.useAccess(otherAccess)).toEqual({
      loading: false,
      allowed: true,
    });
  });

  it("should return true if user has manage access for a manage check", () => {
    (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
      accessRules: ["test.test.manage"],
      loading: false,
    });

    expect(accessApi.useAccess(testManageAccess)).toEqual({
      loading: false,
      allowed: true,
    });
  });

  it("should return loading state if access rules are loading", () => {
    (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
      accessRules: [],
      loading: true,
    });

    expect(accessApi.useAccess(testReadAccess)).toEqual({
      loading: true,
      allowed: false,
    });
  });

  it("should return true if user has manage access for a read check", () => {
    (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
      accessRules: ["test.test.manage"],
      loading: false,
    });

    // User has test.manage, which implies test.read
    expect(accessApi.useAccess(testReadAccess)).toEqual({
      loading: false,
      allowed: true,
    });
  });

  describe("useProcedureAccess (create gate)", () => {
    // A create procedure with no parent gate, and one gated on a parent system.
    const createProc = proc({ by: "create", teamIdParam: "teamId", idField: "id" });
    const createForSystemProc = proc({
      by: "create",
      teamIdParam: "teamId",
      idField: "id",
      parent: {
        type: foreignResourceType({ qualified: "catalog.system" }),
        idParam: "systemId",
      },
    });

    beforeEach(() => {
      canCreateQueryResult = { data: undefined, isLoading: false };
    });

    it("allows via the global rule without consulting the team query", () => {
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: ["test.test.manage"],
        loading: false,
        isAuthenticated: true,
      });
      // Team query would say no — global must still win.
      canCreateQueryResult = { data: { allowed: false }, isLoading: false };

      expect(accessApi.useProcedureAccess(createProc)).toMatchObject({
        loading: false,
        allowed: true,
      });
    });

    it("allows a global PARENT manager for a parent-gated create", () => {
      // No global create rule and no team grant — but global manage on the
      // PARENT type (catalog.system) must offer the create affordance, matching
      // the backend's parent-gated create.
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: ["catalog.system.manage"],
        loading: false,
        isAuthenticated: true,
      });
      canCreateQueryResult = { data: { allowed: false }, isLoading: false };

      expect(accessApi.useProcedureAccess(createForSystemProc)).toMatchObject({
        loading: false,
        allowed: true,
      });
    });

    it("allows via a team grant when the global rule is absent", () => {
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: [],
        loading: false,
        isAuthenticated: true,
      });
      canCreateQueryResult = { data: { allowed: true }, isLoading: false };

      expect(accessApi.useProcedureAccess(createForSystemProc)).toMatchObject({
        loading: false,
        allowed: true,
      });
    });

    it("denies when neither the global rule nor a team grant applies", () => {
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: [],
        loading: false,
        isAuthenticated: true,
      });
      canCreateQueryResult = { data: { allowed: false }, isLoading: false };

      expect(accessApi.useProcedureAccess(createProc)).toMatchObject({
        loading: false,
        allowed: false,
      });
    });

    it("reports loading while the global rule is still resolving", () => {
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: [],
        loading: true,
      });

      expect(accessApi.useProcedureAccess(createProc)).toMatchObject({
        loading: true,
        allowed: false,
      });
    });
  });

  describe("useUsableAccess (team-aware 'is this relevant to me')", () => {
    const createProc = proc({ by: "create", teamIdParam: "teamId", idField: "id" });
    const operateProc = proc({ by: "id", idParam: "id" });

    const asUser = ({ rules }: { rules: string[] }) =>
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: rules,
        loading: false,
        isAuthenticated: true,
      });

    beforeEach(() => {
      canCreateQueryResult = { data: undefined, isLoading: false };
      accessibleTypesQueryResult = { data: undefined, isLoading: false };
    });

    it("global rule holder: allowed without a team grant", () => {
      asUser({ rules: ["test.test.manage"] });
      expect(accessApi.useUsableAccess(operateProc)).toMatchObject({
        loading: false,
        allowed: true,
      });
    });

    it("team grant holder only: allowed through any-object team access", () => {
      asUser({ rules: [] });
      accessibleTypesQueryResult = {
        data: { types: ["test.test"] },
        isLoading: false,
      };
      expect(accessApi.useUsableAccess(operateProc)).toMatchObject({
        loading: false,
        allowed: true,
      });
      expect(lastAccessibleTypesQueryInput).toMatchObject({ action: "manage" });
    });

    it("neither: denied", () => {
      asUser({ rules: [] });
      accessibleTypesQueryResult = {
        data: { types: ["other.thing"] },
        isLoading: false,
      };
      canCreateQueryResult = { data: { allowed: false }, isLoading: false };
      expect(accessApi.useUsableAccess(operateProc).allowed).toBe(false);
      expect(accessApi.useUsableAccess(createProc).allowed).toBe(false);
    });

    it("team creator grant: a create procedure is usable", () => {
      asUser({ rules: [] });
      canCreateQueryResult = { data: { allowed: true }, isLoading: false };
      expect(accessApi.useUsableAccess(createProc)).toMatchObject({
        loading: false,
        allowed: true,
      });
    });
  });

  describe("useProcedureAccess (parentScope gate)", () => {
    // "Test things for system X": own rule test.test.read/manage + access to X.
    const readForSystem: ProcedureWithMeta = {
      "~orpc": {
        meta: {
          userType: "authenticated",
          operationType: "query",
          access: [testReadAccess],
          instanceAccess: { by: "parent", type: foreignResourceType({ qualified: "catalog.system" }), idParam: "systemId" },
        },
      },
    };
    const manageForSystem = proc({
      by: "parent",
      type: foreignResourceType({ qualified: "catalog.system" }),
      idParam: "systemId",
    });

    beforeEach(() => {
      accessibleQueryResult = { data: undefined, isLoading: false };
    });

    const rules = (accessRules: string[]) =>
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules,
        loading: false,
        isAuthenticated: true,
      });

    it("system read WITHOUT the procedure's own rule is not enough", () => {
      rules(["catalog.system.read"]);
      // No team grant either.
      accessibleQueryResult = { data: { accessibleIds: [] }, isLoading: false };
      expect(
        accessApi.useProcedureAccess(readForSystem, { systemId: "s1" }),
      ).toMatchObject({ loading: false, allowed: false });
    });

    it("allows own rule + system read, both held globally", () => {
      rules(["test.test.read", "catalog.system.read"]);
      expect(
        accessApi.useProcedureAccess(readForSystem, { systemId: "s1" }),
      ).toMatchObject({ loading: false, allowed: true });
    });

    it("allows a team viewer on the system without the global rules", () => {
      rules([]);
      accessibleQueryResult = {
        data: { accessibleIds: ["s1"] },
        isLoading: false,
      };
      expect(
        accessApi.useProcedureAccess(readForSystem, { systemId: "s1" }),
      ).toMatchObject({ loading: false, allowed: true });
      expect(lastAccessibleQueryEnabled).toBe(true);
    });

    it("denies a team grant on a different system", () => {
      rules([]);
      accessibleQueryResult = {
        data: { accessibleIds: ["s2"] },
        isLoading: false,
      };
      expect(
        accessApi.useProcedureAccess(readForSystem, { systemId: "s1" }),
      ).toMatchObject({ loading: false, allowed: false });
    });

    it("denies without a resolved parent id when the rules are not global", () => {
      rules([]);
      expect(accessApi.useProcedureAccess(manageForSystem)).toMatchObject({
        loading: false,
        allowed: false,
      });
    });

    it("does not fire team queries for anonymous callers", () => {
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: ["test.test.read", "catalog.system.read"],
        loading: false,
        isAuthenticated: false,
      });
      // A signed-in-only procedure is refused for a guest before any rule
      // (the anonymous role's rules do not open it), with no team query.
      expect(
        accessApi.useProcedureAccess(readForSystem, { systemId: "s1" }),
      ).toMatchObject({ loading: false, allowed: false });
      expect(lastAccessibleQueryEnabled).toBe(false);
    });
  });

  describe("useProcedureAccess (parentScope recordKey gate)", () => {
    // A bulk-by-parent read: the server throws FORBIDDEN unless the own rule is
    // held globally OR a team grant covers a requested parent.
    const bulkRead: ProcedureWithMeta = {
      "~orpc": {
        meta: {
          userType: "authenticated",
          operationType: "query",
          access: [testReadAccess],
          instanceAccess: { by: "parentRecord", type: foreignResourceType({ qualified: "catalog.system" }), key: "byId" },
        },
      },
    };
    const rules = (accessRules: string[], isAuthenticated = true) =>
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules,
        loading: false,
        isAuthenticated,
      });

    beforeEach(() => {
      teamGrantsQueryResult = { data: undefined, isLoading: false };
      lastTeamGrantsQueryEnabled = undefined;
    });

    it("allows when the own rule is held globally, without asking the server", () => {
      rules(["test.test.read"]);
      expect(accessApi.useProcedureAccess(bulkRead)).toMatchObject({
        loading: false,
        allowed: true,
      });
      expect(lastTeamGrantsQueryEnabled).toBe(false);
    });

    it("denies a caller with neither the own rule nor any team grant (the query stays disabled instead of erroring)", () => {
      rules(["catalog.system.read"]);
      teamGrantsQueryResult = { data: { read: [], operate: [], manage: [], create: [] }, isLoading: false };
      expect(accessApi.useProcedureAccess(bulkRead)).toMatchObject({
        loading: false,
        allowed: false,
      });
    });

    it("allows a team viewer: a read-level role on a parent is enough", () => {
      rules([]);
      teamGrantsQueryResult = {
        data: { read: ["catalog.system"], operate: [], manage: [], create: [] },
        isLoading: false,
      };
      expect(accessApi.useProcedureAccess(bulkRead)).toMatchObject({
        loading: false,
        allowed: true,
      });
      expect(lastTeamGrantsQueryEnabled).toBe(true);
    });

    it("denies a team grant on a different type", () => {
      rules([]);
      teamGrantsQueryResult = {
        data: { read: ["incident.incident"], operate: [], manage: [], create: [] },
        isLoading: false,
      };
      expect(accessApi.useProcedureAccess(bulkRead)).toMatchObject({
        loading: false,
        allowed: false,
      });
    });

    it("reports loading while the grant lookup resolves", () => {
      rules([]);
      teamGrantsQueryResult = { data: undefined, isLoading: true };
      expect(accessApi.useProcedureAccess(bulkRead)).toMatchObject({
        loading: true,
        allowed: false,
      });
    });

    it("never fires the authenticated-only lookup for anonymous callers", () => {
      rules([], false);
      expect(accessApi.useProcedureAccess(bulkRead)).toMatchObject({
        loading: false,
        allowed: false,
      });
      expect(lastTeamGrantsQueryEnabled).toBe(false);
    });
  });

  describe("useCanAccessType", () => {
    beforeEach(() => {
      teamGrantsQueryResult = { data: undefined, isLoading: false };
    });

    it("allows via the global rule regardless of the team set", () => {
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: ["test.test.manage"],
        loading: false,
      });
      teamGrantsQueryResult = { data: everyLevelOn([]), isLoading: false };

      expect(
        accessApi.useCanAccessType({
          accessRule: testManageAccess,
          objectType: TEST_TYPE,
        }),
      ).toEqual({ loading: false, allowed: true });
    });

    it("allows when the team set contains the objectType", () => {
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: [],
        loading: false,
        isAuthenticated: true,
      });
      teamGrantsQueryResult = {
        data: everyLevelOn([TEST_TYPE]),
        isLoading: false,
      };

      expect(
        accessApi.useCanAccessType({
          accessRule: testManageAccess,
          objectType: TEST_TYPE,
        }),
      ).toEqual({ loading: false, allowed: true });
    });

    it("allows via the parentType (managing the parent unlocks the surface)", () => {
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: [],
        loading: false,
        isAuthenticated: true,
      });
      teamGrantsQueryResult = {
        data: everyLevelOn([CATALOG_SYSTEM_TYPE]),
        isLoading: false,
      };

      expect(
        accessApi.useCanAccessType({
          accessRule: testManageAccess,
          objectType: TEST_TYPE,
          parentType: CATALOG_SYSTEM_TYPE,
        }),
      ).toEqual({ loading: false, allowed: true });
    });

    it("denies when neither the global rule nor the team set applies", () => {
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: [],
        loading: false,
        isAuthenticated: true,
      });
      teamGrantsQueryResult = {
        data: everyLevelOn(["some.other"]),
        isLoading: false,
      };

      expect(
        accessApi.useCanAccessType({
          accessRule: testManageAccess,
          objectType: TEST_TYPE,
          parentType: CATALOG_SYSTEM_TYPE,
        }),
      ).toEqual({ loading: false, allowed: false });
    });
  });

  describe("a read surface and team Viewers and Responders", () => {
    const signedIn = () =>
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: [],
        loading: false,
        isAuthenticated: true,
      });
    const readProc = proc({ by: "listFilter" });
    const viewerOf = (type: string): TeamGrantAnswer => ({
      read: [type],
      operate: [],
      manage: [],
      create: [],
    });

    it("opens a read page and its gate for a team Viewer", () => {
      signedIn();
      teamGrantsQueryResult = { data: viewerOf(TEST_TYPE), isLoading: false };
      const read: ProcedureWithMeta = {
        "~orpc": { meta: { ...readProc["~orpc"].meta, access: [testReadAccess] } },
      };
      expect(accessApi.useSurfaceAccess(read).allowed).toBe(true);
      expect(accessApi.useGateAccess({ procedure: read }).allowed).toBe(true);
      expect(
        accessApi.useCanAccessType({ accessRule: testReadAccess, objectType: TEST_TYPE }).allowed,
      ).toBe(true);
    });

    it("keeps a manage page closed to a team Viewer", () => {
      signedIn();
      teamGrantsQueryResult = { data: viewerOf(TEST_TYPE), isLoading: false };
      expect(accessApi.useSurfaceAccess(readProc).allowed).toBe(false);
      expect(accessApi.useGateAccess({ procedure: readProc }).allowed).toBe(false);
      expect(
        accessApi.useCanAccessType({ accessRule: testManageAccess, objectType: TEST_TYPE }).allowed,
      ).toBe(false);
    });
  });

  describe("useSurfaceAccess (derived from the contract procedure)", () => {
    // A no-instance utility/list procedure gated on the manage rule: its
    // `type-scoped` mode resolves the surface objectType (test.test) straight
    // from the access rule, so the surface gate needs no hand-passed type.
    const surfaceProc = proc({ by: "type" });

    beforeEach(() => {
      teamGrantsQueryResult = { data: undefined, isLoading: false };
    });

    it("allows via the global rule (surface objectType derived from the proc)", () => {
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: ["test.test.manage"],
        loading: false,
        isAuthenticated: true,
      });
      teamGrantsQueryResult = { data: everyLevelOn([]), isLoading: false };

      expect(accessApi.useSurfaceAccess(surfaceProc)).toEqual({
        loading: false,
        allowed: true,
      });
    });

    it("allows when the team set contains the derived objectType", () => {
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: [],
        loading: false,
        isAuthenticated: true,
      });
      teamGrantsQueryResult = {
        data: everyLevelOn([TEST_TYPE]),
        isLoading: false,
      };

      expect(accessApi.useSurfaceAccess(surfaceProc)).toEqual({
        loading: false,
        allowed: true,
      });
    });

    it("denies when neither the global rule nor the team set grants the type", () => {
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: [],
        loading: false,
        isAuthenticated: true,
      });
      teamGrantsQueryResult = {
        data: everyLevelOn(["some.other"]),
        isLoading: false,
      };

      expect(accessApi.useSurfaceAccess(surfaceProc)).toEqual({
        loading: false,
        allowed: false,
      });
    });
  });

  describe("useResourceAccess", () => {
    beforeEach(() => {
      accessibleQueryResult = { data: undefined, isLoading: false };
    });

    it("grants every id when the user holds the global rule", () => {
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: ["test.test.manage"],
        loading: false,
      });

      const { hasGlobal, canAccess } = accessApi.useResourceAccess({
        accessRule: testManageAccess,
        objectType: TEST_TYPE,
        resourceIds: ["a", "b"],
      });
      expect(hasGlobal).toBe(true);
      expect(canAccess("a")).toBe(true);
      expect(canAccess("z")).toBe(true);
    });

    it("grants only the team-accessible subset when the global rule is absent", () => {
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: [],
        loading: false,
        isAuthenticated: true,
      });
      accessibleQueryResult = {
        data: { accessibleIds: ["a"] },
        isLoading: false,
      };

      const { hasGlobal, canAccess } = accessApi.useResourceAccess({
        accessRule: testManageAccess,
        objectType: TEST_TYPE,
        resourceIds: ["a", "b"],
      });
      expect(hasGlobal).toBe(false);
      expect(canAccess("a")).toBe(true);
      expect(canAccess("b")).toBe(false);
    });

    it("fails closed (no access) while the global rule is resolving", () => {
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: [],
        loading: true,
      });

      const { loading, canAccess } = accessApi.useResourceAccess({
        accessRule: testManageAccess,
        objectType: TEST_TYPE,
        resourceIds: ["a"],
      });
      expect(loading).toBe(true);
      expect(canAccess("a")).toBe(false);
    });
  });

  // Anonymous callers must NEVER fire the authenticated-only capability RPCs
  // (canCreate / myManageableTypes / listMyAccessibleResources): a guest holds
  // no team grants, so the call can only fail with 401 "Authentication
  // required" and spam the backend log. Regression guard for that 401 noise.
  describe("anonymous callers keep authenticated-only RPCs disabled", () => {
    beforeEach(() => {
      canCreateQueryResult = { data: undefined, isLoading: false };
      accessibleQueryResult = { data: undefined, isLoading: false };
      teamGrantsQueryResult = { data: undefined, isLoading: false };
      lastCanCreateQueryEnabled = undefined;
      lastAccessibleQueryEnabled = undefined;
      lastTeamGrantsQueryEnabled = undefined;
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: [],
        loading: false,
        isAuthenticated: false,
      });
    });

    it("useProcedureAccess (create) leaves the canCreate query disabled and denies", () => {
      const result = accessApi.useProcedureAccess(
        proc({ by: "create", teamIdParam: "teamId", idField: "id" }),
      );

      expect(lastCanCreateQueryEnabled).toBe(false);
      expect(result).toEqual({ loading: false, allowed: false });
    });

    it("useCanAccessType leaves the myManageableTypes query disabled and denies", () => {
      const result = accessApi.useCanAccessType({
        accessRule: testManageAccess,
        objectType: TEST_TYPE,
      });

      expect(lastTeamGrantsQueryEnabled).toBe(false);
      expect(result).toEqual({ loading: false, allowed: false });
    });

    it("useGateAccess with a team-scoped procedure leaves the query disabled and denies", () => {
      const result = accessApi.useGateAccess({
        procedure: proc({ by: "id", idParam: "id" }),
      });

      expect(lastTeamGrantsQueryEnabled).toBe(false);
      expect(result).toEqual({ loading: false, allowed: false });
    });

    it("useResourceAccess leaves the listMyAccessibleResources query disabled and fails closed", () => {
      const { loading, hasGlobal, canAccess } = accessApi.useResourceAccess({
        accessRule: testManageAccess,
        objectType: TEST_TYPE,
        resourceIds: ["a"],
      });

      expect(lastAccessibleQueryEnabled).toBe(false);
      expect(loading).toBe(false);
      expect(hasGlobal).toBe(false);
      expect(canAccess("a")).toBe(false);
    });
  });

  // The counterpart guard: an AUTHENTICATED caller without the global rule
  // must still consult the team-derived RPCs, or team-scoped users lose their
  // capability-gated surfaces entirely.
  describe("authenticated team-scoped callers still fetch the capability RPCs", () => {
    beforeEach(() => {
      canCreateQueryResult = { data: undefined, isLoading: false };
      accessibleQueryResult = { data: undefined, isLoading: false };
      teamGrantsQueryResult = { data: undefined, isLoading: false };
      lastCanCreateQueryEnabled = undefined;
      lastAccessibleQueryEnabled = undefined;
      lastTeamGrantsQueryEnabled = undefined;
      (useAccessRules as ReturnType<typeof mock>).mockReturnValue({
        accessRules: [],
        loading: false,
        isAuthenticated: true,
      });
    });

    it("useProcedureAccess (create) enables the canCreate query", () => {
      accessApi.useProcedureAccess(
        proc({ by: "create", teamIdParam: "teamId", idField: "id" }),
      );

      expect(lastCanCreateQueryEnabled).toBe(true);
    });

    it("useCanAccessType enables the myManageableTypes query", () => {
      accessApi.useCanAccessType({
        accessRule: testManageAccess,
        objectType: TEST_TYPE,
      });

      expect(lastTeamGrantsQueryEnabled).toBe(true);
    });

    it("useGateAccess with a team-scoped procedure enables the query", () => {
      accessApi.useGateAccess({
        procedure: proc({ by: "id", idParam: "id" }),
      });

      expect(lastTeamGrantsQueryEnabled).toBe(true);
    });

    it("useResourceAccess enables the listMyAccessibleResources query", () => {
      accessApi.useResourceAccess({
        accessRule: testManageAccess,
        objectType: TEST_TYPE,
        resourceIds: ["a"],
      });

      expect(lastAccessibleQueryEnabled).toBe(true);
    });
  });
});
