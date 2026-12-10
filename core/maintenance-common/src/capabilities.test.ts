import { describe, expect, test } from "bun:test";
import { qualifyAccessRuleId, rulesForCapabilities, validateCapabilityRegistry, presetForLevel, flattenAccessRules } from "@checkstack/common";
import { catalogCapabilities } from "@checkstack/catalog-common";
import { maintenanceAccess } from "./access";
import { maintenanceCapabilities } from "./capabilities";

const all = [...Object.values(catalogCapabilities), ...Object.values(maintenanceCapabilities)];

describe("maintenance capabilities", () => {
  test("the registry validates with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities: all })).toEqual([]);
  });

  test("every access rule is claimed by exactly one capability", () => {
    const claimed = Object.values(maintenanceCapabilities).flatMap((c) => c.ruleIds);
    const declared = flattenAccessRules(maintenanceAccess).map((rule) =>
      qualifyAccessRuleId({ pluginId: "maintenance" }, rule),
    );
    expect([...claimed].toSorted()).toEqual([...declared].toSorted());
  });

  test("only View maintenances is public-safe", () => {
    const publicSafe = Object.values(maintenanceCapabilities)
      .filter((c) => c.publicSafe)
      .map((c) => c.id);
    expect(publicSafe).toEqual(["maintenance.view"]);
  });

  test("internal detail is an explicit capability that respond and manage include", () => {
    expect(maintenanceCapabilities.viewInternal.title).toBe(
      "View internal maintenance updates",
    );
    const respondRules = rulesForCapabilities({
      ids: [maintenanceCapabilities.respond.id],
      registry: all,
    });
    expect(respondRules).toContain("maintenance.maintenance-internal.read");
    const manageRules = rulesForCapabilities({
      ids: [maintenanceCapabilities.manage.id],
      registry: all,
    });
    expect(manageRules).toContain("maintenance.maintenance-internal.read");
    expect(manageRules).toContain("maintenance.maintenance.manage");
  });

  test("a viewer preset sees maintenances but not internal detail; a responder does", () => {
    const viewer = presetForLevel({ level: "view", registry: all });
    const responder = presetForLevel({ level: "operate", registry: all });
    expect(viewer.capabilityIds).toContain("maintenance.view");
    expect(viewer.capabilityIds).not.toContain("maintenance.viewInternal");
    expect(responder.capabilityIds).toContain("maintenance.respond");
    expect(responder.capabilityIds).toContain("maintenance.viewInternal");
    expect(responder.capabilityIds).not.toContain("maintenance.manage");
  });
});
