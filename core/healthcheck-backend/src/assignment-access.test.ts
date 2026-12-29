import { describe, expect, test } from "bun:test";
import type { AuthService, AuthUser } from "@checkstack/backend-api";
import {
  canManageConfigurationByTeam,
  canReadConfiguration,
  canReadConfigurationScope,
  hasGlobalConfigurationRead,
  listReadableSystemIds,
  resolveAssignmentRowScope,
  resolveAssociateConfigurationAccess,
} from "./assignment-access";

/**
 * Regression guard for the configuration-centric assignment authorization:
 * a global `configuration.read`/`.manage` (or wildcard/service) reader of a
 * configuration that is not private yields every assignment row, so does a
 * team role that manages the configuration (direct, or Editor on every
 * assigned system); other readers are restricted to the systems they may read,
 * anyone else is forbidden, and an auth (S2S) failure never widens access:
 * a list throws, a single check denies.
 */

const QUALIFIED_READ = "healthcheck.healthcheck.read";
const QUALIFIED_MANAGE = "healthcheck.healthcheck.manage";
const QUALIFIED_SYSTEM_READ = "catalog.system.read";
const QUALIFIED_SYSTEM_MANAGE = "catalog.system.manage";

const realUser = (accessRules: string[]): AuthUser => ({
  type: "user",
  id: "u1",
  accessRules,
});

// Cast is unavoidable for a partial mock: the helpers only touch
// `listAccessibleObjectIds` / `check`, and implementing the full AuthService
// here would just be noise.
const authWith = (impl: Partial<AuthService>): AuthService =>
  impl as unknown as AuthService;

describe("hasGlobalConfigurationRead", () => {
  test("true for global read, global manage, wildcard, and services; false otherwise", () => {
    expect(hasGlobalConfigurationRead(realUser([QUALIFIED_READ]))).toBe(true);
    expect(hasGlobalConfigurationRead(realUser([QUALIFIED_MANAGE]))).toBe(true);
    expect(hasGlobalConfigurationRead(realUser(["*"]))).toBe(true);
    expect(
      hasGlobalConfigurationRead({ type: "service", pluginId: "slo" }),
    ).toBe(true);
    expect(
      hasGlobalConfigurationRead(realUser([QUALIFIED_SYSTEM_MANAGE])),
    ).toBe(false);
    expect(hasGlobalConfigurationRead(undefined)).toBe(false);
  });
});

describe("resolveAssignmentRowScope", () => {
  const base = { canRead: false, canManage: false, readableSystemIds: [] };

  test("a global reader whose read verdict holds sees every row", () => {
    expect(
      resolveAssignmentRowScope({
        ...base,
        user: realUser([QUALIFIED_READ]),
        canRead: true,
      }),
    ).toEqual({ kind: "all" });
  });

  test("a global reader of a configuration PRIVATE to other teams is forbidden", () => {
    // The platform verdict denies (private), and no system is readable.
    expect(
      resolveAssignmentRowScope({ ...base, user: realUser([QUALIFIED_READ]) }),
    ).toEqual({ kind: "forbidden" });
  });

  test("a team manager of the configuration sees every row", () => {
    expect(
      resolveAssignmentRowScope({
        ...base,
        user: realUser([]),
        canRead: true,
        canManage: true,
        readableSystemIds: ["sys-1"],
      }),
    ).toEqual({ kind: "all" });
  });

  test("a team reader (e.g. Viewer on one assigned system) is scoped to readable systems", () => {
    expect(
      resolveAssignmentRowScope({
        ...base,
        user: realUser([]),
        canRead: true,
        readableSystemIds: ["sys-1"],
      }),
    ).toEqual({ kind: "scoped", systemIds: ["sys-1"] });
  });

  test("a direct read grant with no readable system sees every row", () => {
    expect(
      resolveAssignmentRowScope({
        ...base,
        user: realUser([]),
        canRead: true,
      }),
    ).toEqual({ kind: "all" });
  });

  test("system grants alone scope the rows to those systems", () => {
    expect(
      resolveAssignmentRowScope({
        ...base,
        user: realUser([]),
        readableSystemIds: ["sys-1"],
      }),
    ).toEqual({ kind: "scoped", systemIds: ["sys-1"] });
  });

  test("no verdict and no readable system is forbidden", () => {
    expect(
      resolveAssignmentRowScope({ ...base, user: realUser([]) }),
    ).toEqual({ kind: "forbidden" });
  });

  test("services see every row; a missing user is forbidden", () => {
    expect(
      resolveAssignmentRowScope({
        ...base,
        user: { type: "service", pluginId: "slo" },
      }),
    ).toEqual({ kind: "all" });
    expect(
      resolveAssignmentRowScope({
        ...base,
        user: undefined,
        readableSystemIds: ["sys-1"],
      }),
    ).toEqual({ kind: "forbidden" });
  });

  test("a read rule from ANOTHER plugin does not unlock the rows", () => {
    expect(
      resolveAssignmentRowScope({
        ...base,
        user: realUser(["incident.incident.read"]),
      }),
    ).toEqual({ kind: "forbidden" });
  });
});

describe("canReadConfiguration / canManageConfigurationByTeam", () => {
  test("asks the platform for a READ verdict, passing the caller's global flag", async () => {
    const seen: { objectId: string; action: string; hasGlobalAccess: boolean }[] =
      [];
    const auth = authWith({
      check: async ({ objectType, objectId, action, hasGlobalAccess }) => {
        expect(objectType).toBe("healthcheck.healthcheck");
        seen.push({ objectId, action, hasGlobalAccess });
        return { hasAccess: objectId === "cfg-1" };
      },
    });

    await expect(
      canReadConfiguration({
        auth,
        user: realUser([]),
        configurationId: "cfg-1",
      }),
    ).resolves.toBe(true);
    await expect(
      canReadConfiguration({
        auth,
        user: realUser([QUALIFIED_READ]),
        configurationId: "cfg-2",
      }),
    ).resolves.toBe(false);
    expect(seen).toEqual([
      { objectId: "cfg-1", action: "read", hasGlobalAccess: false },
      { objectId: "cfg-2", action: "read", hasGlobalAccess: true },
    ]);
  });

  test("the manage verdict is team-only (global manage is not consulted)", async () => {
    const auth = authWith({
      check: async ({ action, hasGlobalAccess }) => ({
        hasAccess: action === "manage" && !hasGlobalAccess,
      }),
    });
    await expect(
      canManageConfigurationByTeam({
        auth,
        user: realUser([QUALIFIED_MANAGE]),
        configurationId: "cfg-1",
      }),
    ).resolves.toBe(true);
  });

  test("services are trusted for read", async () => {
    await expect(
      canReadConfiguration({
        auth: authWith({}),
        user: { type: "service", pluginId: "gitops" },
        configurationId: "cfg-1",
      }),
    ).resolves.toBe(true);
  });

  test("fails CLOSED when the auth S2S errors", async () => {
    const auth = authWith({
      check: async () => {
        throw new Error("auth down");
      },
    });

    await expect(
      canReadConfiguration({
        auth,
        user: realUser([]),
        configurationId: "cfg-1",
      }),
    ).resolves.toBe(false);
    await expect(
      canManageConfigurationByTeam({
        auth,
        user: realUser([]),
        configurationId: "cfg-1",
      }),
    ).resolves.toBe(false);
  });
});

describe("listReadableSystemIds", () => {
  test("resolves the team-granted subset keyed on catalog.system read", async () => {
    const auth = authWith({
      listAccessibleObjectIds: async ({ objectType, action, objectIds }) => {
        expect(objectType).toBe("catalog.system");
        expect(action).toBe("read");
        return objectIds.filter((id) => id === "sys-1");
      },
    });

    await expect(
      listReadableSystemIds({
        auth,
        user: realUser([]),
        allSystemIds: ["sys-1", "sys-2"],
      }),
    ).resolves.toEqual(["sys-1"]);
  });

  test("the global catalog.system read rule is passed to the platform decision (private systems stay hidden)", async () => {
    const auth = authWith({
      listAccessibleObjectIds: async ({ objectIds, hasGlobalAccess }) =>
        // The platform hides the private system even from a global reader.
        hasGlobalAccess ? objectIds.filter((id) => id !== "sys-private") : [],
    });

    await expect(
      listReadableSystemIds({
        auth,
        user: realUser([QUALIFIED_SYSTEM_READ]),
        allSystemIds: ["sys-1", "sys-private"],
      }),
    ).resolves.toEqual(["sys-1"]);
    await expect(
      listReadableSystemIds({
        auth,
        user: realUser([]),
        allSystemIds: ["sys-1"],
      }),
    ).resolves.toEqual([]);
  });

  test("throws when the auth S2S errors, never an empty answer", async () => {
    const auth = authWith({
      listAccessibleObjectIds: async () => {
        throw new Error("auth down");
      },
    });

    await expect(
      listReadableSystemIds({
        auth,
        user: realUser([]),
        allSystemIds: ["sys-1"],
      }),
    ).rejects.toThrow("auth down");
  });
});

describe("canReadConfigurationScope", () => {
  const configurationId = "cfg-1";

  test("global configuration read allows (platform verdict) without the assignment lookup", async () => {
    const auth = authWith({
      check: async ({ hasGlobalAccess }) => ({ hasAccess: hasGlobalAccess }),
    });

    await expect(
      canReadConfigurationScope({
        auth,
        user: realUser([QUALIFIED_READ]),
        configurationId,
        getAssignedSystemIds: async () => {
          throw new Error("must not be called");
        },
      }),
    ).resolves.toBe(true);
  });

  test("a configuration private to other teams denies a global reader", async () => {
    const auth = authWith({
      check: async () => ({ hasAccess: false }),
      listAccessibleObjectIds: async () => [],
    });

    await expect(
      canReadConfigurationScope({
        auth,
        user: realUser([QUALIFIED_READ, QUALIFIED_SYSTEM_READ]),
        configurationId,
        getAssignedSystemIds: async () => ["sys-private"],
      }),
    ).resolves.toBe(false);
  });

  test("a team role on the CONFIGURATION (direct or inherited) allows without the assignment lookup", async () => {
    const auth = authWith({
      check: async () => ({ hasAccess: true }),
    });

    await expect(
      canReadConfigurationScope({
        auth,
        user: realUser([]),
        configurationId,
        getAssignedSystemIds: async () => {
          throw new Error("must not be called");
        },
      }),
    ).resolves.toBe(true);
  });

  test("read access to an ASSIGNED system allows even without a configuration grant", async () => {
    const auth = authWith({
      check: async () => ({ hasAccess: false }),
      listAccessibleObjectIds: async ({ objectIds }) =>
        objectIds.filter((id) => id === "sys-1"),
    });

    await expect(
      canReadConfigurationScope({
        auth,
        user: realUser([]),
        configurationId,
        getAssignedSystemIds: async () => ["sys-1", "sys-2"],
      }),
    ).resolves.toBe(true);
  });

  test("a system grant unrelated to the configuration's assignments denies", async () => {
    const auth = authWith({
      check: async () => ({ hasAccess: false }),
      listAccessibleObjectIds: async () => [],
    });

    await expect(
      canReadConfigurationScope({
        auth,
        user: realUser([]),
        configurationId,
        getAssignedSystemIds: async () => ["sys-2"],
      }),
    ).resolves.toBe(false);
  });

  test("an unassigned configuration denies a caller with only system grants", async () => {
    const auth = authWith({
      check: async () => ({ hasAccess: false }),
      listAccessibleObjectIds: async () => {
        throw new Error("must not be called for an empty id set");
      },
    });

    await expect(
      canReadConfigurationScope({
        auth,
        user: realUser([]),
        configurationId,
        getAssignedSystemIds: async () => [],
      }),
    ).resolves.toBe(false);
  });

  test("missing user denies", async () => {
    await expect(
      canReadConfigurationScope({
        auth: authWith({}),
        user: undefined,
        configurationId,
        getAssignedSystemIds: async () => ["sys-1"],
      }),
    ).resolves.toBe(false);
  });

  test("fails CLOSED when the assignment lookup errors", async () => {
    const auth = authWith({
      check: async () => ({ hasAccess: false }),
    });

    await expect(
      canReadConfigurationScope({
        auth,
        user: realUser([]),
        configurationId,
        getAssignedSystemIds: async () => {
          throw new Error("db down");
        },
      }),
    ).resolves.toBe(false);
  });
});

describe("resolveAssociateConfigurationAccess", () => {
  test("a caller that can read the configuration may attach it", () => {
    expect(
      resolveAssociateConfigurationAccess({
        user: realUser([QUALIFIED_READ]),
        alreadyAssociated: false,
        canRead: true,
      }),
    ).toBe(true);
  });

  test("a trusted service may attach any configuration", () => {
    expect(
      resolveAssociateConfigurationAccess({
        user: { type: "service", pluginId: "gitops" } as AuthUser,
        alreadyAssociated: false,
        canRead: false,
      }),
    ).toBe(true);
  });

  test("a system manager that cannot read the configuration is denied, even with a global read rule (a private configuration)", () => {
    for (const user of [
      realUser([QUALIFIED_SYSTEM_MANAGE]),
      realUser([QUALIFIED_READ]),
    ]) {
      expect(
        resolveAssociateConfigurationAccess({
          user,
          alreadyAssociated: false,
          canRead: false,
        }),
      ).toBe(false);
    }
  });

  test("updating an existing assignment attaches nothing new and stays allowed", () => {
    expect(
      resolveAssociateConfigurationAccess({
        user: realUser([QUALIFIED_SYSTEM_MANAGE]),
        alreadyAssociated: true,
        canRead: false,
      }),
    ).toBe(true);
  });

  test("an anonymous caller is denied", () => {
    expect(
      resolveAssociateConfigurationAccess({
        user: undefined,
        alreadyAssociated: true,
        canRead: true,
      }),
    ).toBe(false);
  });
});
