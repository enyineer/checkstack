import { describe, expect, test } from "bun:test";
import {
  qualifyAccessRuleId,
  rulesForCapabilities,
  validateCapabilityRegistry,
  presetForLevel,
} from "@checkstack/common";
import { catalogCapabilities } from "@checkstack/catalog-common";
import { incidentInternalRule, incidentResource } from "./access";
import { incidentCapabilities } from "./capabilities";

const all = [...Object.values(catalogCapabilities), ...Object.values(incidentCapabilities)];

describe("incident capabilities", () => {
  test("the registry validates with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities: all })).toEqual([]);
  });

  test("every access rule is claimed by exactly one capability", () => {
    const claimed = Object.values(incidentCapabilities).flatMap((c) => c.ruleIds);
    const declared = [...incidentResource.allRules, incidentInternalRule].map((rule) =>
      qualifyAccessRuleId({ pluginId: "incident" }, rule),
    );
    expect([...claimed].toSorted()).toEqual([...declared].toSorted());
  });

  test("only View incidents is public-safe", () => {
    const publicSafe = Object.values(incidentCapabilities)
      .filter((c) => c.publicSafe)
      .map((c) => c.id);
    expect(publicSafe).toEqual(["incident.view"]);
  });

  test("internal detail is an explicit capability that respond and manage include", () => {
    expect(incidentCapabilities.viewInternal.title).toBe(
      "View internal incident updates",
    );
    const respondRules = rulesForCapabilities({
      ids: [incidentCapabilities.respond.id],
      registry: all,
    });
    expect(respondRules).toContain("incident.incident-internal.read");
    const manageRules = rulesForCapabilities({
      ids: [incidentCapabilities.manage.id],
      registry: all,
    });
    expect(manageRules).toContain("incident.incident-internal.read");
    expect(manageRules).toContain("incident.incident.manage");
  });

  test("a viewer preset sees incidents but not internal detail; a responder does", () => {
    const viewer = presetForLevel({ level: "view", registry: all });
    const responder = presetForLevel({ level: "operate", registry: all });
    expect(viewer.capabilityIds).toContain("incident.view");
    expect(viewer.capabilityIds).not.toContain("incident.viewInternal");
    expect(responder.capabilityIds).toContain("incident.respond");
    expect(responder.capabilityIds).toContain("incident.viewInternal");
    expect(responder.capabilityIds).not.toContain("incident.manage");
  });
});
