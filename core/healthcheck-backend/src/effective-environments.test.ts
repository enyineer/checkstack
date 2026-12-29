import { describe, it, test, expect } from "bun:test";
import {
  resolveEffectiveEnvironments,
  resolveRunSlices,
  resolveSatelliteRunSlices,
  selectionAllowsSlice,
} from "./effective-environments";
import type { Environment } from "@checkstack/catalog-common";

const env = (
  id: string,
  name: string,
  metadata: Record<string, unknown> | null = {},
): Environment => ({
  id,
  name,
  description: null,
  systemIds: [],
  metadata,
  isDefault: false,
  createdAt: new Date(),
  updatedAt: new Date(),
});

describe("resolveEffectiveEnvironments", () => {
  const membership = [
    env("prod", "Production", { baseUrl: "https://prod" }),
    env("staging", "Staging", { baseUrl: "https://staging" }),
  ];

  it("null selector returns ALL current environments", () => {
    const result = resolveEffectiveEnvironments({
      environmentIds: null,
      membership,
    });
    expect(result.map((e) => e.id)).toEqual(["prod", "staging"]);
    expect(result[0]).toEqual({
      id: "prod",
      name: "Production",
      fields: { baseUrl: "https://prod" },
    });
  });

  it("undefined selector behaves like null (all environments)", () => {
    const result = resolveEffectiveEnvironments({
      environmentIds: undefined,
      membership,
    });
    expect(result.map((e) => e.id)).toEqual(["prod", "staging"]);
  });

  it("empty array selector opts out (env-less single run)", () => {
    const result = resolveEffectiveEnvironments({
      environmentIds: [],
      membership,
    });
    expect(result).toEqual([]);
  });

  it("explicit subset returns exactly those, intersected with membership", () => {
    const result = resolveEffectiveEnvironments({
      environmentIds: ["staging"],
      membership,
    });
    expect(result.map((e) => e.id)).toEqual(["staging"]);
  });

  it("preserves membership order regardless of selector order", () => {
    const result = resolveEffectiveEnvironments({
      environmentIds: ["staging", "prod"],
      membership,
    });
    expect(result.map((e) => e.id)).toEqual(["prod", "staging"]);
  });

  it("silently drops explicit ids no longer in membership (stale-ref prune)", () => {
    const result = resolveEffectiveEnvironments({
      environmentIds: ["prod", "deleted-env"],
      membership,
    });
    expect(result.map((e) => e.id)).toEqual(["prod"]);
  });

  it("null metadata becomes empty fields", () => {
    const result = resolveEffectiveEnvironments({
      environmentIds: null,
      membership: [env("e1", "E1", null)],
    });
    expect(result[0]?.fields).toEqual({});
  });

  it("empty membership under null selector yields env-less (empty result)", () => {
    const result = resolveEffectiveEnvironments({
      environmentIds: null,
      membership: [],
    });
    expect(result).toEqual([]);
  });
});

describe("resolveRunSlices", () => {
  const membership = [env("prod", "Production"), env("staging", "Staging")];
  const idsOf = (args: Parameters<typeof resolveRunSlices>[0]) =>
    resolveRunSlices(args).map((slice) => slice?.id ?? null);

  it("runs once per effective environment", () => {
    expect(idsOf({ environmentIds: null, membership })).toEqual(["prod", "staging"]);
    expect(idsOf({ environmentIds: ["staging", "gone"], membership })).toEqual(["staging"]);
  });

  it("runs once without an environment when none applies", () => {
    expect(idsOf({ environmentIds: [], membership })).toEqual([null]);
    expect(idsOf({ environmentIds: null, membership: [] })).toEqual([null]);
  });

  it("does not run at all when every selected environment is gone", () => {
    expect(idsOf({ environmentIds: ["gone"], membership })).toEqual([]);
    expect(idsOf({ environmentIds: ["gone"], membership: [] })).toEqual([]);
  });
});

describe("selectionAllowsSlice", () => {
  it("goes by the selection alone", () => {
    expect(selectionAllowsSlice({ environmentIds: null, environmentId: "prod" })).toBe(true);
    expect(selectionAllowsSlice({ environmentIds: null, environmentId: null })).toBe(true);
    expect(selectionAllowsSlice({ environmentIds: ["prod"], environmentId: "prod" })).toBe(true);
    expect(selectionAllowsSlice({ environmentIds: ["prod"], environmentId: "staging" })).toBe(false);
    expect(selectionAllowsSlice({ environmentIds: ["prod"], environmentId: null })).toBe(false);
    expect(selectionAllowsSlice({ environmentIds: [], environmentId: null })).toBe(true);
    expect(selectionAllowsSlice({ environmentIds: [], environmentId: "prod" })).toBe(false);
  });
});

describe("resolveSatelliteRunSlices", () => {
  const membership = [env("env-prod", "Production"), env("env-stage", "Staging")];
  const idsFor = ({
    environmentIds = null,
    members = membership,
    satelliteEnvironmentIds,
  }: {
    environmentIds?: string[] | null;
    members?: Environment[];
    satelliteEnvironmentIds: string[] | null | undefined;
  }) =>
    resolveSatelliteRunSlices({
      environmentIds,
      membership: members,
      satelliteEnvironmentIds,
    }).map((slice) => slice?.id ?? null);

  test("an unscoped satellite runs every environment the assignment resolved to", () => {
    // The backfill-free default: a NULL column means no scoping, so existing
    // assignments keep behaving exactly as they did.
    for (const satelliteEnvironmentIds of [undefined, null]) {
      expect(idsFor({ satelliteEnvironmentIds })).toEqual(["env-prod", "env-stage"]);
    }
  });

  test("a scoped satellite runs only its own environments, in the assignment's order", () => {
    // The point of the feature: the prod satellite probes prod, and never
    // reaches for a staging endpoint it may have no route to.
    expect(idsFor({ satelliteEnvironmentIds: ["env-prod"] })).toEqual(["env-prod"]);
    expect(idsFor({ satelliteEnvironmentIds: ["env-stage", "env-prod"] })).toEqual([
      "env-prod",
      "env-stage",
    ]);
  });

  test("a satellite can NARROW but never widen the assignment's scope", () => {
    expect(
      idsFor({ environmentIds: ["env-prod"], satelliteEnvironmentIds: ["env-prod", "env-stage"] }),
    ).toEqual(["env-prod"]);
  });

  test("an empty selector opts the satellite out into a single env-less run", () => {
    expect(idsFor({ satelliteEnvironmentIds: [] })).toEqual([null]);
  });

  test("an assignment that opted out runs env-less on a scoped satellite too", () => {
    expect(idsFor({ environmentIds: [], satelliteEnvironmentIds: ["env-prod"] })).toEqual([null]);
  });

  test("nothing runs when the selected environments are gone", () => {
    expect(idsFor({ satelliteEnvironmentIds: ["gone"] })).toEqual([]);
    expect(idsFor({ members: [], satelliteEnvironmentIds: ["env-prod"] })).toEqual([]);
    expect(idsFor({ environmentIds: ["gone"], satelliteEnvironmentIds: [] })).toEqual([]);
  });
});
