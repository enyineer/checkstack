import { describe, expect, it } from "bun:test";
import type { Target } from "@checkstack/automation-common";
import {
  fakeReader,
  lookupOf,
  sampleCatalog,
} from "./fake-target-providers";
import type { AutomationTargetProvider } from "@checkstack/automation-backend-api";
import {
  dimensionName,
  dimensionProblem,
  matchTargetMembership,
  resolveTarget,
  summarizeTargetPart,
  type TargetProviderLookup,
} from "./target-resolver";

const allProviders = () => {
  const catalog = sampleCatalog();
  return lookupOf(Object.values(catalog));
};

const sorted = (ids: ReadonlyArray<string>) => [...ids].toSorted();

describe("resolveTarget - include union", () => {
  it("resolves systems alone", async () => {
    const result = await resolveTarget({
      target: { systems: ["s1", "s2"] },
      providers: allProviders(),
    });
    expect(sorted(result.systemIds)).toEqual(["s1", "s2"]);
    expect(result.issues).toEqual([]);
  });

  it("unions systems, groups and teams without duplicates", async () => {
    const result = await resolveTarget({
      target: { systems: ["s1"], groups: ["g_web"], teams: ["t_sre"] },
      providers: allProviders(),
    });
    expect(sorted(result.systemIds)).toEqual(["s1", "s3", "s4", "s5", "s6"]);
    expect(result.parts.map((p) => [p.dimension, p.role, p.systemCount])).toEqual(
      [
        ["systems", "include", 1],
        ["groups", "include", 2],
        ["teams", "include", 2],
      ],
    );
  });

  it("dedupes ids listed twice", async () => {
    const result = await resolveTarget({
      target: { groups: ["g_pay", "g_pay"] },
      providers: allProviders(),
    });
    expect(result.parts[0]?.ids).toEqual(["g_pay"]);
    expect(sorted(result.systemIds)).toEqual(["s1", "s2", "s3"]);
  });
});

describe("resolveTarget - environments as a scope", () => {
  it("alone, selects the systems linked to the environments", async () => {
    const result = await resolveTarget({
      target: { environments: ["e_stage"] },
      providers: allProviders(),
    });
    expect(sorted(result.systemIds)).toEqual(["s2", "s6"]);
    expect(result.environmentScope).toEqual({
      include: ["e_stage"],
      exclude: [],
    });
    expect(result.parts[0]?.role).toBe("scope");
  });

  it("with another dimension, intersects", async () => {
    const result = await resolveTarget({
      target: { groups: ["g_pay"], environments: ["e_prod"] },
      providers: allProviders(),
    });
    // g_pay = s1, s2, s3; e_prod = s1, s3, s4, s5
    expect(sorted(result.systemIds)).toEqual(["s1", "s3"]);
  });

  it("leaves the environment scope open without environments", async () => {
    const result = await resolveTarget({
      target: { groups: ["g_pay"] },
      providers: allProviders(),
    });
    expect(result.environmentScope).toEqual({ exclude: [] });
  });
});

describe("resolveTarget - exclusions", () => {
  it("subtracts excluded systems, groups and teams", async () => {
    const result = await resolveTarget({
      target: {
        groups: ["g_pay", "g_web"],
        exclude: { systems: ["s1"], groups: ["g_web"] },
      },
      providers: allProviders(),
    });
    // include s1..s4, minus s1, minus s3,s4
    expect(result.systemIds).toEqual(["s2"]);
    const excludeParts = result.parts.filter((p) => p.role === "exclude");
    expect(excludeParts.map((p) => [p.dimension, p.systemCount])).toEqual([
      ["systems", 1],
      ["groups", 2],
    ]);
  });

  it("counts only systems actually removed", async () => {
    const result = await resolveTarget({
      target: { systems: ["s1"], exclude: { teams: ["t_sre"] } },
      providers: allProviders(),
    });
    expect(result.systemIds).toEqual(["s1"]);
    expect(result.parts.at(-1)?.systemCount).toBe(0);
  });

  it("drops environment slices without removing systems", async () => {
    const result = await resolveTarget({
      target: {
        environments: ["e_prod", "e_stage"],
        exclude: { environments: ["e_stage"] },
      },
      providers: allProviders(),
    });
    expect(result.environmentScope).toEqual({
      include: ["e_prod"],
      exclude: ["e_stage"],
    });
    // Systems linked to e_stage stay; only their e_stage slice is skipped.
    expect(sorted(result.systemIds)).toEqual([
      "s1",
      "s2",
      "s3",
      "s4",
      "s5",
      "s6",
    ]);
    expect(result.parts.at(-1)).toMatchObject({
      dimension: "environments",
      role: "exclude",
      applied: true,
    });
  });
});

describe("resolveTarget - dimension support", () => {
  it("rejects dimensions the outcome does not declare and skips them", async () => {
    const result = await resolveTarget({
      target: { systems: ["s1"], teams: ["t_sre"] },
      providers: allProviders(),
      allowedDimensions: ["systems", "groups"],
      outcomeLabel: "System becomes unhealthy",
    });
    expect(result.systemIds).toEqual(["s1"]);
    expect(result.issues).toEqual([
      {
        path: ["target", "teams"],
        message:
          '"System becomes unhealthy" cannot be targeted by teams. Use systems, groups instead.',
      },
    ]);
    expect(result.parts.find((p) => p.dimension === "teams")?.applied).toBe(
      false,
    );
  });

  it("flags an unsupported exclude dimension too", async () => {
    const result = await resolveTarget({
      target: { systems: ["s1"], exclude: { environments: ["e_prod"] } },
      providers: allProviders(),
      allowedDimensions: ["systems"],
    });
    expect(result.issues.map((i) => i.path)).toEqual([
      ["target", "exclude", "environments"],
    ]);
  });

  it("reports a dimension with no provider", async () => {
    const catalog = sampleCatalog();
    const result = await resolveTarget({
      target: { systems: ["s1"], groups: ["g_pay"] },
      providers: lookupOf([catalog.systems]),
    });
    expect(result.systemIds).toEqual(["s1"]);
    expect(result.issues[0]?.path).toEqual(["target", "groups"]);
    expect(result.issues[0]?.message).toContain("No plugin");
  });

  it("matches nothing when only unusable dimensions are listed", async () => {
    const result = await resolveTarget({
      target: { teams: ["t_sre"] },
      providers: allProviders(),
      allowedDimensions: ["systems"],
    });
    expect(result.systemIds).toEqual([]);
    expect(result.issues).toHaveLength(1);
  });

  it("reports unknown ids with their index", async () => {
    const result = await resolveTarget({
      target: { groups: ["g_pay", "g_gone"] },
      providers: allProviders(),
    });
    expect(result.issues).toEqual([
      {
        path: ["target", "groups", 1],
        message: 'Unknown group "g_gone". It may have been deleted; pick it again.',
      },
    ]);
    expect(result.parts[0]?.unknownIds).toEqual(["g_gone"]);
    expect(sorted(result.systemIds)).toEqual(["s1", "s2", "s3"]);
  });
});

describe("resolveTarget - visibility", () => {
  it("moves systems the reader cannot read to hiddenSystemIds", async () => {
    const catalog = sampleCatalog({
      readable: new Set(["s1", "s3", "g_pay"]),
    });
    const result = await resolveTarget({
      target: { groups: ["g_pay"] },
      providers: lookupOf(Object.values(catalog)),
      reader: fakeReader,
    });
    expect(result.systemIds).toEqual(["s1", "s3"]);
    expect(result.hiddenSystemIds).toEqual(["s2"]);
  });

  it("fails closed without a systems provider", async () => {
    const catalog = sampleCatalog();
    const result = await resolveTarget({
      target: { groups: ["g_pay"] },
      providers: lookupOf([catalog.groups]),
      reader: fakeReader,
    });
    expect(result.systemIds).toEqual([]);
    expect(sorted(result.hiddenSystemIds)).toEqual(["s1", "s2", "s3"]);
  });

  it("skips the visibility call when nothing matched", async () => {
    const catalog = sampleCatalog();
    await resolveTarget({
      target: { systems: ["s1"], exclude: { systems: ["s1"] } },
      providers: lookupOf(Object.values(catalog)),
      reader: fakeReader,
    });
    expect(catalog.systems.calls).not.toContain("filterReadable");
  });
});

describe("matchTargetMembership", () => {
  const cases: Array<{
    name: string;
    target: Target;
    systemId: string;
    matched: boolean;
    matchedBy?: string[];
  }> = [
    { name: "direct system", target: { systems: ["s1"] }, systemId: "s1", matched: true, matchedBy: ["systems"] },
    { name: "group member", target: { groups: ["g_pay"] }, systemId: "s2", matched: true, matchedBy: ["groups"] },
    { name: "not a member", target: { groups: ["g_pay"] }, systemId: "s5", matched: false },
    { name: "env alone", target: { environments: ["e_prod"] }, systemId: "s4", matched: true, matchedBy: ["environments"] },
    { name: "group + env intersect", target: { groups: ["g_pay"], environments: ["e_prod"] }, systemId: "s3", matched: true, matchedBy: ["groups", "environments"] },
    { name: "group member outside env", target: { groups: ["g_pay"], environments: ["e_prod"] }, systemId: "s2", matched: false },
    { name: "excluded system", target: { groups: ["g_pay"], exclude: { systems: ["s2"] } }, systemId: "s2", matched: false },
    { name: "excluded by team", target: { environments: ["e_prod"], exclude: { teams: ["t_sre"] } }, systemId: "s5", matched: false },
  ];
  for (const c of cases) {
    it(c.name, async () => {
      const result = await matchTargetMembership({
        target: c.target,
        providers: allProviders(),
        systemId: c.systemId,
      });
      expect(result.matched).toBe(c.matched);
      if (c.matchedBy) expect(result.matchedBy).toEqual(c.matchedBy as never);
    });
  }

  it("agrees with resolveTarget on every sample system", async () => {
    const target: Target = {
      groups: ["g_pay", "g_web"],
      teams: ["t_sre"],
      environments: ["e_prod"],
      exclude: { systems: ["s4"] },
    };
    const resolved = await resolveTarget({ target, providers: allProviders() });
    for (const systemId of ["s1", "s2", "s3", "s4", "s5", "s6"]) {
      const { matched } = await matchTargetMembership({
        target,
        providers: allProviders(),
        systemId,
      });
      expect(matched).toBe(resolved.systemIds.includes(systemId));
    }
  });

  it("does not match through an undeclared dimension", async () => {
    const result = await matchTargetMembership({
      target: { teams: ["t_sre"] },
      providers: allProviders(),
      systemId: "s5",
      allowedDimensions: ["systems"],
    });
    expect(result.matched).toBe(false);
  });
});

describe("summarizeTargetPart", () => {
  it("names what the reader can see and counts the rest", () => {
    expect(
      summarizeTargetPart({
        providers: { getProvider: () => undefined },
        part: {
          dimension: "groups",
          role: "include",
          ids: ["g1", "g2"],
          systemCount: 12,
          unknownIds: [],
          applied: true,
        },
        names: new Map([["g1", "Payments"]]),
      }),
    ).toBe("Include groups Payments, 1 other group: 12 systems.");
  });

  it("describes scope, exclusion and skipped parts", () => {
    const base = { ids: ["x"], unknownIds: [] as string[], applied: true };
    const names = new Map([["x", "Prod"]]);
    expect(
      summarizeTargetPart({
        providers: { getProvider: () => undefined },
        part: { ...base, dimension: "environments", role: "scope", systemCount: 1 },
        names,
      }),
    ).toBe("Limit to environment Prod: 1 system linked.");
    expect(
      summarizeTargetPart({
        providers: { getProvider: () => undefined },
        part: { ...base, dimension: "environments", role: "exclude", systemCount: 0 },
        names,
      }),
    ).toBe("Exclude environment Prod: those environment slices are skipped.");
    expect(
      summarizeTargetPart({
        providers: { getProvider: () => undefined },
        part: { ...base, dimension: "systems", role: "exclude", systemCount: 1 },
        names,
      }),
    ).toBe("Exclude system Prod: 1 system removed.");
    expect(
      summarizeTargetPart({
        providers: { getProvider: () => undefined },
        part: { ...base, dimension: "teams", role: "include", systemCount: 0, applied: false },
        names,
      }),
    ).toBe("Team Prod: not applied (see issues).");
  });
});

describe("contributed target dimensions are named, never by id", () => {
  const contributed = {
    dimension: "acme.clusters",
    label: "Clusters",
  } as unknown as AutomationTargetProvider;
  const withProvider: TargetProviderLookup = {
    getProvider: (d) => (d === "acme.clusters" ? contributed : undefined),
  };
  const none: TargetProviderLookup = { getProvider: () => undefined };

  it("uses the provider's label", () => {
    expect(dimensionName({ dimension: "acme.clusters", providers: withProvider })).toBe("clusters");
    const reason = dimensionProblem({
      dimension: "acme.clusters",
      allowedDimensions: ["systems"],
      providers: withProvider,
    });
    expect(reason).toContain("cannot be targeted by clusters");
    expect(reason).not.toContain("acme.clusters");
  });

  it("never prints the id when no plugin provides the dimension", () => {
    const reason = dimensionProblem({ dimension: "acme.clusters", providers: none });
    expect(reason).toBeDefined();
    expect(reason).not.toContain("acme.clusters");
  });
});
