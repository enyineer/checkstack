import { describe, it, expect } from "bun:test";
import {
  ACCESS_MODE_DESCRIPTORS,
  buildAuthorizationSpec,
} from "./access-modes";
import {
  defineAccessRule,
  foreignResourceType,
  type AccessRule,
  type InstanceAccess,
  type InstanceAccessMode,
} from "./access-utils";

/** Build an AccessRule for a plugin. */
function rule(
  resource: string,
  level: "read" | "manage",
  pluginId: string,
): AccessRule {
  return defineAccessRule({ plugin: { pluginId }, label: "Test", labelPlural: "Tests", resource, level, description: `${resource} ${level}` });
}

const systemType = foreignResourceType({ qualified: "catalog.system" });

/** One config per mode, so the descriptor table is checked against the union. */
const SAMPLE_CONFIGS: { [K in InstanceAccessMode]: Extract<InstanceAccess, { by: K }> } = {
  global: { by: "global" },
  id: { by: "id", idParam: "id" },
  listFilter: { by: "listFilter" },
  record: { by: "record", key: "items" },
  create: { by: "create" },
  parent: { by: "parent", type: systemType, idParam: "systemId" },
  parentRecord: { by: "parentRecord", type: systemType, key: "bySystem" },
  bulk: { by: "bulk", idsParam: "ids" },
  type: { by: "type" },
  object: { by: "object", typeParam: "objectType", idParam: "objectId" },
};

describe("ACCESS_MODE_DESCRIPTORS", () => {
  it("has exactly one descriptor per mode of the union", () => {
    expect(Object.keys(ACCESS_MODE_DESCRIPTORS).sort()).toEqual(
      Object.keys(SAMPLE_CONFIGS).sort(),
    );
  });

  it("every descriptor's discriminant matches its map entry", () => {
    for (const key of Object.keys(SAMPLE_CONFIGS) as InstanceAccessMode[]) {
      expect(ACCESS_MODE_DESCRIPTORS[key].by).toBe(key);
    }
  });
});

describe("buildAuthorizationSpec", () => {
  it("a global-only rule requires that rule and adds no instance clause", () => {
    const spec = buildAuthorizationSpec(
      { userType: "authenticated", access: [rule("system", "read", "catalog")] },
      "catalog",
    );
    expect(spec.globalRules).toEqual(["catalog.system.read"]);
    expect(spec.instance).toEqual([]);
    expect(spec.summary).toContain("catalog.system.read");
    expect(spec.summary).toContain("Requires an authenticated user or application");
  });

  it("an id mode becomes a global OR-override plus a team-grant clause", () => {
    const spec = buildAuthorizationSpec(
      {
        userType: "authenticated",
        access: [rule("system", "read", "catalog")],
        instanceAccess: { by: "id", idParam: "systemId" },
      },
      "catalog",
    );
    expect(spec.globalRules).toEqual(["catalog.system.read"]);
    expect(spec.instance).toHaveLength(1);
    expect(spec.instance[0].mode).toBe("id");
    expect(spec.instance[0].facts).toMatchObject({
      resourceType: "catalog.system",
      action: "read",
      idParam: "systemId",
    });
    expect(spec.summary).toContain("catalog.system.read");
    expect(spec.summary).toContain("team read grant on the catalog.system");
    expect(spec.summary).toContain("`systemId`");
  });

  it("listFilter explains the database-level scope before pagination", () => {
    const spec = buildAuthorizationSpec(
      {
        access: [rule("incident", "read", "incident")],
        instanceAccess: { by: "listFilter" },
      },
      "incident",
    );
    expect(spec.instance[0].mode).toBe("listFilter");
    expect(spec.summary).toContain("before pagination");
    expect(spec.summary).toContain("incident.incident");
  });

  it("an object override applies to the access rule (admin OR per-object)", () => {
    const spec = buildAuthorizationSpec(
      {
        userType: "authenticated",
        access: [rule("teams", "manage", "auth")],
        instanceAccess: { by: "object", typeParam: "objectType", idParam: "objectId", action: "manage" },
      },
      "auth",
    );
    expect(spec.globalRules).toEqual(["auth.teams.manage"]);
    expect(spec.instance).toHaveLength(1);
    expect(spec.instance[0].mode).toBe("object");
    expect(spec.instance[0].facts).toMatchObject({
      typeParam: "objectType",
      idParam: "objectId",
      action: "manage",
      dynamicType: true,
    });
    expect(spec.summary).toContain("auth.teams.manage");
    expect(spec.summary).toContain("`objectType`/`objectId`");
    expect(spec.summary).toContain("team-private objects require a team grant");
  });

  it("parent describes the parent type and its id path", () => {
    const spec = buildAuthorizationSpec(
      {
        access: [rule("incident", "read", "incident")],
        instanceAccess: { by: "parent", type: systemType, idParam: "systemId", action: "read" },
      },
      "incident",
    );
    expect(spec.instance[0].mode).toBe("parent");
    expect(spec.instance[0].facts).toMatchObject({
      parentResourceType: "catalog.system",
      action: "read",
    });
    expect(spec.summary).toContain("parent catalog.system");
    expect(spec.summary).toContain("`systemId`");
  });

  it("global is the opt-out: the rule is required, no instance clause", () => {
    const spec = buildAuthorizationSpec(
      {
        access: [rule("strategy", "read", "healthcheck")],
        instanceAccess: { by: "global" },
      },
      "healthcheck",
    );
    expect(spec.globalRules).toEqual(["healthcheck.strategy.read"]);
    expect(spec.instance).toEqual([]);
  });

  it("bulk explains per-id partitioning", () => {
    const spec = buildAuthorizationSpec(
      {
        access: [rule("incident", "manage", "incident")],
        instanceAccess: { by: "bulk", idsParam: "ids" },
      },
      "incident",
    );
    expect(spec.instance[0].mode).toBe("bulk");
    expect(spec.summary).toContain("`ids`");
    expect(spec.summary).toContain("forbidden");
  });

  it("type describes 'any team grant of the type'", () => {
    const spec = buildAuthorizationSpec(
      {
        access: [rule("system", "read", "catalog")],
        instanceAccess: { by: "type" },
      },
      "catalog",
    );
    expect(spec.instance[0].mode).toBe("type");
    expect(spec.summary).toContain("ANY team grant for catalog.system");
  });

  it("no access rules yields an honest 'no additional access rule' summary", () => {
    const spec = buildAuthorizationSpec({ userType: "public", access: [] }, "catalog");
    expect(spec.globalRules).toEqual([]);
    expect(spec.instance).toEqual([]);
    expect(spec.summary).toContain("No additional access rule");
    expect(spec.summary).toContain("Open to anyone");
  });

  it("renders a handler-enforced accessNote as a distinct additional rule", () => {
    const spec = buildAuthorizationSpec(
      {
        userType: "authenticated",
        access: [rule("configuration", "read", "healthcheck")],
        accessNote: {
          summary:
            "also authorized by a team read grant on the configuration or an assigned system",
        },
      },
      "healthcheck",
    );
    expect(spec.globalRules).toEqual(["healthcheck.configuration.read"]);
    expect(spec.handlerNote).toContain("assigned system");
    // The note is surfaced as an explicitly handler-enforced addendum, NOT folded
    // into the machine-derived OR-list.
    expect(spec.summary).toContain("Additional handler-enforced rule:");
    expect(spec.summary).toContain("assigned system");
  });

  it("anonymous endpoints read as no-auth-required", () => {
    const spec = buildAuthorizationSpec({ userType: "anonymous", access: [] }, "status-page");
    expect(spec.summary).toContain("No authentication required");
  });
});

describe("interactive-only procedures", () => {
  it("say so in their authorization", () => {
    const base = { userType: "user" as const, access: [] };
    const spec = buildAuthorizationSpec({ ...base, interactiveOnly: true }, "auth");
    expect(spec.interactiveOnly).toBe(true);
    expect(spec.summary).toContain("Only from your own signed-in session");
    expect(buildAuthorizationSpec(base, "auth").summary).not.toContain("signed-in session");
  });
});
