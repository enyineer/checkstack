import { describe, expect, test } from "bun:test";
import { defineCapabilities, qualifyAccessRuleId, validateCapabilityRegistry, flattenAccessRules } from "@checkstack/common";
import { catalogCapabilities } from "@checkstack/catalog-common";
import { dashboardsAccess } from "./access";
import { dashboardsCapabilities } from "./capabilities";
import { dashboardsContract } from "./rpc-contract";

// Stand-in for catalog's "View systems" until the catalog capabilities are
// wired in; it only has to exist so `requires` resolves.
const catalogStub = defineCapabilities(
  { pluginId: "catalog" },
  {
    viewSystems: {
      title: "View systems",
      description: "See systems.",
      level: "view",
      rules: [],
      publicSafe: true,
    },
  },
);
const all = [
  ...Object.values(catalogCapabilities),
  ...Object.values(dashboardsCapabilities),
];

type Meta = {
  access?: Array<{ resource: string; level: string }>;
  instanceAccess?: {
    global?: boolean;
    typeScoped?: unknown;
    listKey?: string;
  };
};
const metaOf = (name: keyof typeof dashboardsContract): Meta =>
  (dashboardsContract[name] as unknown as { "~orpc": { meta: Meta } })["~orpc"]
    .meta;

describe("dashboards capabilities", () => {
  test("the registry validates with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities: all })).toEqual([]);
  });

  test("every access rule is claimed by exactly one capability", () => {
    const claimed = Object.values(dashboardsCapabilities).flatMap(
      (c) => c.ruleIds,
    );
    const declared = flattenAccessRules(dashboardsAccess).map((rule) =>
      qualifyAccessRuleId({ pluginId: "dashboards" }, rule),
    );
    expect([...claimed].toSorted()).toEqual([...declared].toSorted());
  });

  test("only viewing a published dashboard is public-safe", () => {
    expect(
      Object.values(dashboardsCapabilities)
        .filter((c) => c.publicSafe)
        .map((c) => c.id),
    ).toEqual(["dashboards.viewPublished"]);
  });

  test("the organization home dashboard is an admin capability", () => {
    expect(dashboardsCapabilities.setHome.level).toBe("admin");
    expect(dashboardsCapabilities.build.level).toBe("edit");
  });
});

describe("dashboards contract honours team grants", () => {
  test("list, get and home reads are type-scoped, not global-only", () => {
    for (const name of [
      "listDashboards",
      "getDashboard",
      "getHomeDashboard",
    ] as const) {
      const ia = metaOf(name).instanceAccess;
      expect(ia?.global).toBeUndefined();
      expect(ia?.typeScoped).toBeDefined();
    }
  });

  test("personal home state needs no rule (any signed-in user)", () => {
    expect(metaOf("setMyHomeDashboard").access).toEqual([]);
    expect(metaOf("resetMyHomeDashboard").access).toEqual([]);
  });

  test("the organization home dashboard is global-only under its own rule", () => {
    const meta = metaOf("setGlobalHomeDashboard");
    expect(meta.access?.[0]?.resource).toBe("home");
    expect(meta.instanceAccess?.global).toBe(true);
  });
});
