import { describe, expect, it } from "bun:test";
import type { PreviewRoleChangeOutput } from "@checkstack/auth-common";
import {
  buildRoleDiffModel,
  describeAffected,
  describeIssuePath,
} from "./role-preview.logic";
import { TEST_CATALOG } from "./catalog.fixture";

function preview(partial: Partial<PreviewRoleChangeOutput>): PreviewRoleChangeOutput {
  return {
    valid: true,
    issues: [],
    summary: "Change role.",
    diff: {
      gainedCapabilities: [],
      lostCapabilities: [],
      gainedRules: [],
      lostRules: [],
      adminLevelGained: [],
    },
    effectiveCapabilities: [],
    affected: { users: 0, applications: 0, guests: false },
    warnings: [],
    ...partial,
  };
}

describe("describeAffected", () => {
  it("counts people with the right plural", () => {
    expect(
      describeAffected({ affected: { users: 3, applications: 1, guests: false }, isNew: false }),
    ).toBe("Affects 3 users and 1 application.");
    expect(
      describeAffected({ affected: { users: 1, applications: 0, guests: false }, isNew: false }),
    ).toBe("Affects 1 user.");
  });

  it("names guests and the empty cases", () => {
    expect(
      describeAffected({ affected: { users: 0, applications: 0, guests: true }, isNew: false }),
    ).toBe("Affects every visitor who is not signed in.");
    expect(
      describeAffected({ affected: { users: 0, applications: 0, guests: false }, isNew: false }),
    ).toBe("Nobody has this role right now.");
    expect(
      describeAffected({ affected: { users: 0, applications: 0, guests: false }, isNew: true }),
    ).toContain("Nobody has this role yet");
  });
});

describe("describeIssuePath", () => {
  const draft = {
    addedCapabilities: ["incident.view", "nope"],
    removedCapabilities: ["catalog.viewSystems"],
    extraRules: ["a.b.read"],
  };
  it("names the capability or rule an issue points at", () => {
    expect(describeIssuePath({ path: "addedCapabilities.0", draft, catalog: TEST_CATALOG })).toBe(
      "View incidents",
    );
    expect(describeIssuePath({ path: "addedCapabilities.1", draft, catalog: TEST_CATALOG })).toBe(
      "nope",
    );
    expect(describeIssuePath({ path: "removedCapabilities.0", draft, catalog: TEST_CATALOG })).toBe(
      "View systems",
    );
    expect(describeIssuePath({ path: "extraRules.0", draft, catalog: TEST_CATALOG })).toBe("a.b.read");
    expect(describeIssuePath({ path: "basePreset", draft, catalog: TEST_CATALOG })).toBe("Start from");
    expect(describeIssuePath({ path: "extraRules.9", draft, catalog: TEST_CATALOG })).toBeUndefined();
  });
});

describe("buildRoleDiffModel", () => {
  it("groups gained and lost capabilities by feature and flags admin level", () => {
    const model = buildRoleDiffModel({
      preview: preview({
        diff: {
          gainedCapabilities: ["incident.manage", "incident.respond", "catalog.viewSystems"],
          lostCapabilities: ["healthcheck.edit"],
          gainedRules: ["incident.incident.manage"],
          lostRules: [],
          adminLevelGained: ["incident.manage"],
        },
        affected: { users: 12, applications: 0, guests: false },
        warnings: ["Grants admin-level capabilities."],
      }),
      catalog: TEST_CATALOG,
      draft: {},
      isNew: false,
    });
    expect(model.canSave).toBe(true);
    expect(model.gained.map((g) => g.title)).toEqual(["Catalog", "Incidents"]);
    expect(model.gained[1]!.capabilities.map((c) => [c.title, c.level])).toEqual([
      ["Manage incidents", "admin"],
      ["Respond to incidents", "operate"],
    ]);
    expect(model.lost[0]!.title).toBe("Health checks");
    expect(model.affectedText).toBe("Affects 12 users.");
    expect(model.warnings).toHaveLength(1);
    expect(model.noChangeText).toBeUndefined();
  });

  it("blocks saving and lists every issue with its fix", () => {
    const model = buildRoleDiffModel({
      preview: preview({
        valid: false,
        issues: [
          {
            code: "removed-but-required",
            path: "removedCapabilities.0",
            message: 'Capability "catalog.viewSystems" is removed but stays granted.',
            fix: "Also remove View incidents.",
          },
          {
            code: "unknown-rule",
            path: "extraRules.0",
            message: "Unknown rule.",
            fix: "Pick a rule.",
          },
        ],
      }),
      catalog: TEST_CATALOG,
      draft: { removedCapabilities: ["catalog.viewSystems"], extraRules: ["a.b.read"] },
      isNew: true,
    });
    expect(model.canSave).toBe(false);
    expect(model.issues).toEqual([
      {
        subject: "View systems",
        message: 'Capability "catalog.viewSystems" is removed but stays granted.',
        fix: "Also remove View incidents.",
      },
      { subject: "a.b.read", message: "Unknown rule.", fix: "Pick a rule." },
    ]);
  });

  it("reports an unchanged role", () => {
    const model = buildRoleDiffModel({
      preview: preview({}),
      catalog: TEST_CATALOG,
      draft: {},
      isNew: false,
    });
    // No permissions before and after: it can be saved, and says what it is.
    expect(model.noChangeText).toBe("This role does not allow anything yet.");
    expect(
      buildRoleDiffModel({
        preview: preview({ effectiveCapabilities: ["incident.view"] }),
        catalog: TEST_CATALOG,
        draft: {},
        isNew: false,
      }).noChangeText,
    ).toBe("Nobody's access changes. Only the name or the description does.");
    expect(model.gained).toEqual([]);
  });
});
