import { describe, expect, it, test } from "bun:test";
import type { CatalogHealthStatuses } from "@checkstack/catalog-common";
import {
  computeGroupRollup,
  matchesHealth,
  resolveSystemHealth,
} from "./healthRollup.logic";

describe("resolveSystemHealth", () => {
  test("returns the reported status", () => {
    const statuses: CatalogHealthStatuses = { a: "degraded" };
    expect(resolveSystemHealth({ systemId: "a", statuses })).toBe("degraded");
  });

  test("absent system is 'unknown', never healthy", () => {
    expect(resolveSystemHealth({ systemId: "x", statuses: {} })).toBe("unknown");
    expect(
      resolveSystemHealth({ systemId: "x", statuses: undefined }),
    ).toBe("unknown");
  });
});

describe("computeGroupRollup", () => {
  test("all members healthy → allHealthy, derived from data not badges", () => {
    const statuses: CatalogHealthStatuses = { a: "healthy", b: "healthy" };
    const rollup = computeGroupRollup({ memberIds: ["a", "b"], statuses });
    expect(rollup.allHealthy).toBe(true);
    expect(rollup.hasData).toBe(true);
    expect(rollup.worst).toBe("healthy");
    expect(rollup.degraded).toBe(0);
    expect(rollup.unhealthy).toBe(0);
  });

  test("one degraded → warning rollup with count, not allHealthy", () => {
    const statuses: CatalogHealthStatuses = { a: "healthy", b: "degraded" };
    const rollup = computeGroupRollup({ memberIds: ["a", "b"], statuses });
    expect(rollup.allHealthy).toBe(false);
    expect(rollup.worst).toBe("degraded");
    expect(rollup.degraded).toBe(1);
    expect(rollup.unhealthy).toBe(0);
  });

  test("unhealthy outranks degraded for worst-of", () => {
    const statuses: CatalogHealthStatuses = {
      a: "degraded",
      b: "unhealthy",
      c: "degraded",
    };
    const rollup = computeGroupRollup({
      memberIds: ["a", "b", "c"],
      statuses,
    });
    expect(rollup.worst).toBe("unhealthy");
    expect(rollup.unhealthy).toBe(1);
    expect(rollup.degraded).toBe(2);
  });

  test("no data at all → hasData false, worst unknown, not allHealthy", () => {
    const rollup = computeGroupRollup({
      memberIds: ["a", "b"],
      statuses: undefined,
    });
    expect(rollup.hasData).toBe(false);
    expect(rollup.allHealthy).toBe(false);
    expect(rollup.unhealthy + rollup.degraded).toBe(0);
    expect(rollup.allHealthy).toBe(false);
  });

  test("mixed healthy + unknown is NOT allHealthy (absence ≠ healthy)", () => {
    const statuses: CatalogHealthStatuses = { a: "healthy" };
    const rollup = computeGroupRollup({ memberIds: ["a", "b"], statuses });
    expect(rollup.allHealthy).toBe(false);
    expect(rollup.hasData).toBe(true);
    // No degraded/unhealthy, but b is unknown → worst is healthy (a), unknown
    // ranks below healthy.
    expect(rollup.worst).toBe("healthy");
  });

  test("empty group is not allHealthy", () => {
    const rollup = computeGroupRollup({ memberIds: [], statuses: {} });
    expect(rollup.allHealthy).toBe(false);
    expect(rollup.hasData).toBe(false);
  });
});

describe("matchesHealth", () => {
  const statuses: CatalogHealthStatuses = {
    h: "healthy",
    d: "degraded",
    u: "unhealthy",
  };

  test("an unconstrained filter matches everything", () => {
    for (const id of ["h", "d", "u", "missing"]) {
      expect(matchesHealth({ systemId: id, health: null, statuses })).toBe(true);
    }
  });

  test("'degraded' hides healthy rows, keeps degraded", () => {
    expect(matchesHealth({ systemId: "d", health: "degraded", statuses })).toBe(
      true,
    );
    expect(matchesHealth({ systemId: "h", health: "degraded", statuses })).toBe(
      false,
    );
  });

  test("'unknown' matches only no-data systems", () => {
    expect(
      matchesHealth({ systemId: "missing", health: "unknown", statuses }),
    ).toBe(true);
    expect(matchesHealth({ systemId: "h", health: "unknown", statuses })).toBe(
      false,
    );
  });

  test("a constrained filter with undefined statuses → everything unknown", () => {
    expect(
      matchesHealth({ systemId: "h", health: "healthy", statuses: undefined }),
    ).toBe(false);
    expect(
      matchesHealth({ systemId: "h", health: "unknown", statuses: undefined }),
    ).toBe(true);
  });
});

/**
 * Regression (@stuajnht): a system that has never been healthy left its group
 * reading healthy on the catalog and "operational" on the status page.
 *
 * The rollup was never the culprit - it already ranks `unknown` below `healthy`
 * and refuses to call a mixed group all-healthy. The backend was reporting
 * `healthy` for a system whose check had never produced a run, so the rollup was
 * told green. These tests pin the rollup's half of the contract: an unmeasured
 * member must never let a group claim health.
 */
describe("a member with no signal never makes a group healthy", () => {
  const statuses = { "sys-ok": "healthy" } as const;

  it("does not report allHealthy when a member is unmeasured", () => {
    const rollup = computeGroupRollup({
      memberIds: ["sys-ok", "sys-never-ran"],
      statuses,
    });
    expect(rollup.allHealthy).toBe(false);
  });

  it("shows neither a failure nor all-healthy", () => {
    // The visible symptom: the group header must not read green while one of
    // its systems has never been measured.
    const rollup = computeGroupRollup({
      memberIds: ["sys-ok", "sys-never-ran"],
      statuses,
    });
    expect(rollup.allHealthy).toBe(false);
    expect(rollup.unhealthy + rollup.degraded).toBe(0);
  });

  it("still surfaces a real failure over an unmeasured member", () => {
    // `unknown` must not mask a genuine outage either.
    const rollup = computeGroupRollup({
      memberIds: ["sys-never-ran", "sys-down"],
      statuses: { "sys-down": "unhealthy" },
    });
    expect(rollup.worst).toBe("unhealthy");
    expect(rollup.unhealthy).toBe(1);
  });

  it("is all-healthy only when EVERY member reported healthy", () => {
    const rollup = computeGroupRollup({
      memberIds: ["sys-ok", "sys-ok-2"],
      statuses: { "sys-ok": "healthy", "sys-ok-2": "healthy" },
    });
    expect(rollup.allHealthy).toBe(true);
    expect(rollup.worst).toBe("healthy");
  });
});
