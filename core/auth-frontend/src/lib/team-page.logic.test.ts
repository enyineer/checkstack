import { describe, expect, it } from "bun:test";
import {
  buildCoverageItems,
  buildOtherGroups,
  buildSystemRows,
  splitTeamGrants,
  systemsSummary,
  topSystemRole,
} from "./team-page.logic";

const grants = [
  { objectType: "catalog.system", objectId: "s1", relation: "viewer" },
  { objectType: "catalog.system", objectId: "s2", relation: "owner" },
  { objectType: "catalog.system", objectId: "s3", relation: "owner" },
  { objectType: "automation.automation", objectId: "a1", relation: "editor" },
  { objectType: "dashboards.dashboard", objectId: "d1", relation: "viewer" },
];

describe("team page model", () => {
  it("splits system grants from direct grants on other objects", () => {
    const { parents, other } = splitTeamGrants({
      grants,
      parentTypes: ["catalog.system"],
    });
    expect(parents.map((g) => g.objectId)).toEqual(["s1", "s2", "s3"]);
    expect(other.map((g) => g.objectId)).toEqual(["a1", "d1"]);
  });

  it("treats everything as direct when no type follows a system", () => {
    const { parents, other } = splitTeamGrants({ grants, parentTypes: [] });
    expect(parents).toEqual([]);
    expect(other).toHaveLength(5);
  });

  it("lists systems with the highest role first, then by name", () => {
    const { parents } = splitTeamGrants({
      grants,
      parentTypes: ["catalog.system"],
    });
    const rows = buildSystemRows({
      grants: parents,
      names: { s1: "Alpha", s2: "Zulu", s3: "Mike" },
    });
    expect(rows.map((r) => `${r.name}:${r.role}`)).toEqual([
      "Mike:owner",
      "Zulu:owner",
      "Alpha:viewer",
    ]);
    expect(topSystemRole({ systems: rows })).toBe("owner");
  });

  it("never shows a raw id: unresolved is unnamed, confirmed-missing is deleted", () => {
    const rows = buildSystemRows({ grants: [grants[0]!], names: {} });
    expect(rows[0]!.name).toBe("Unnamed system");
    expect(rows[0]!.deleted).toBe(false);
    const gone = buildSystemRows({
      grants: [grants[0]!],
      names: {},
      missing: ["s1"],
    });
    expect(gone[0]).toMatchObject({ name: "Deleted system", deleted: true });
  });

  it("names a deleted direct grant by its type", () => {
    const groups = buildOtherGroups({
      grants: [
        { objectType: "incident.incident", objectId: "i1", relation: "owner" },
      ],
      namesByType: {},
      missingByType: { "incident.incident": ["i1"] },
      labelFor: () => "Incident",
    });
    expect(groups[0]!.grants[0]!.name).toBe("Deleted incident");
  });

  it("groups direct grants by type with names", () => {
    const { other } = splitTeamGrants({ grants, parentTypes: ["catalog.system"] });
    const groups = buildOtherGroups({
      grants: other,
      namesByType: {
        "automation.automation": { a1: "Nightly restart" },
        "dashboards.dashboard": { d1: "NOC wall" },
      },
      labelFor: (t) =>
        t === "automation.automation" ? "Automation" : "Dashboard",
    });
    expect(groups.map((g) => g.label)).toEqual(["Automation", "Dashboard"]);
    expect(groups[0]!.grants[0]).toEqual({
      objectId: "a1",
      name: "Nightly restart",
      role: "editor",
    });
  });

  it("counts what the team also covers, in the fixed kind order", () => {
    const kinds: Record<string, { label: string; labelPlural?: string }> = {
      "incident.incident": { label: "Incident" },
      "healthcheck.healthcheck": { label: "Health check" },
      "dashboards.dashboard": { label: "Dashboard" },
      "dependency.dependency": { label: "Dependency", labelPlural: "Dependencies" },
    };
    const items = buildCoverageItems({
      covers: [
        { resourceType: "dashboards.dashboard", count: 1 },
        { resourceType: "incident.incident", count: 12 },
        { resourceType: "healthcheck.healthcheck", count: 4 },
        { resourceType: "dependency.dependency", count: 2 },
        { resourceType: "slo.slo", count: 0 },
      ],
      kindOf: (type) => kinds[type],
    });
    expect(items.map((i) => i.text)).toEqual([
      "12 incidents",
      "4 health checks",
      "1 dashboard",
      "2 dependencies",
    ]);
  });

  it("names an unknown kind from its label", () => {
    const items = buildCoverageItems({
      covers: [{ resourceType: "plugin.widget-thing", count: 3 }],
      kindOf: () => ({ label: "Widget thing" }),
    });
    expect(items[0]!.text).toBe("3 widget things");
  });

  it("explains the empty and non-empty systems states", () => {
    expect(systemsSummary({ count: 0 })).toContain("does not look after any system");
    expect(systemsSummary({ count: 1 })).toContain("1 system.");
    expect(systemsSummary({ count: 4 })).toContain("4 systems");
    expect(systemsSummary({ count: 2 })).not.toContain("—");
  });
});
