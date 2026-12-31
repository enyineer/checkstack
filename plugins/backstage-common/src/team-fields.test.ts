import { describe, expect, it } from "bun:test";

import { backstageImportExtrasSchema, backstageImportProviderForm } from "./import-provider";
import { normalizeGroupRef } from "./team-fields";
import { planTeamSync } from "./team-sync";

describe("normalizeGroupRef", () => {
  it("accepts the short ways to write a group", () => {
    for (const ref of ["payments", "default/payments", "group:default/payments", " Group:default/payments "]) {
      expect(normalizeGroupRef({ ref })).toBe("group:default/payments");
    }
    expect(normalizeGroupRef({ ref: "acme/payments" })).toBe("group:acme/payments");
  });

  it("finds the team of a group that was written short", () => {
    const plan = planTeamSync({
      groups: [
        { groupRef: "group:default/payments", teamName: "Payments", memberUserIds: [], unresolvedMembers: [] },
      ],
      teams: [{ id: "t1", name: "Money", managedByBackstage: false, members: [] }],
      options: { createTeamPerGroup: true, groupTeamMap: { payments: "t1" } },
    });
    expect(plan.teams[0]?.teamName).toBe("Money");
  });
});

describe("the stored team settings", () => {
  const stored = {
    target: "https://backstage.acme.dev",
    namespaces: ["default"],
    kinds: ["component"],
    fallbackTeamId: "team-1",
    groupTeamMap: { "group:default/payments": "team-2" },
  };

  it("keep their shape: what an earlier version saved still opens and saves", () => {
    const parsed = backstageImportProviderForm.schema.parse(stored);
    expect(parsed.fallbackTeamId).toBe("team-1");
    expect(parsed.groupTeamMap).toEqual({ "group:default/payments": "team-2" });
    expect(backstageImportExtrasSchema.parse(stored).groupTeamMap).toEqual(stored.groupTeamMap);
  });

  it("are edited with a team picker, never as a text field for an id", () => {
    const json = backstageImportProviderForm.toJsonSchema() as {
      properties: Record<string, Record<string, unknown>>;
    };
    expect(json.properties.fallbackTeamId?.["x-field-kind"]).toBe("backstage.team");
    expect(json.properties.groupTeamMap?.["x-field-kind"]).toBe("backstage.group-teams");
  });
});
