import { describe, expect, test } from "bun:test";
import { presetForLevel, qualifyAccessRuleId, validateCapabilityRegistry, flattenAccessRules } from "@checkstack/common";
import { catalogCapabilities } from "@checkstack/catalog-common";
import { healthCheckAccess } from "./access";
import { healthcheckCapabilities } from "./capabilities";

const all = [...Object.values(catalogCapabilities), ...Object.values(healthcheckCapabilities)];

describe("healthcheck capabilities", () => {
  test("the registry validates with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities: all })).toEqual([]);
  });

  test("every access rule is claimed by exactly one capability", () => {
    const claimed = Object.values(healthcheckCapabilities).flatMap((c) => c.ruleIds);
    const declared = flattenAccessRules(healthCheckAccess).map((rule) =>
      qualifyAccessRuleId({ pluginId: "healthcheck" }, rule),
    );
    expect([...claimed].toSorted()).toEqual([...declared].toSorted());
  });

  test("only health status is public-safe, configuration is not", () => {
    const publicSafe = Object.values(healthcheckCapabilities)
      .filter((c) => c.publicSafe)
      .map((c) => c.id);
    expect(publicSafe).toEqual(["healthcheck.viewStatus"]);
    expect(healthcheckCapabilities.viewConfigurations.publicSafe).toBe(false);
  });

  test("reading configuration payloads is not in the Viewer preset, status is", () => {
    const viewer = presetForLevel({ level: "view", registry: all });
    expect(viewer.capabilityIds).toContain("healthcheck.viewStatus");
    expect(viewer.capabilityIds).not.toContain("healthcheck.viewConfigurations");
    const responder = presetForLevel({ level: "operate", registry: all });
    expect(responder.capabilityIds).toContain("healthcheck.viewConfigurations");
  });

  test("pausing and resuming is the operate level, building is edit", () => {
    expect(healthcheckCapabilities.operateChecks.level).toBe("operate");
    expect(healthcheckCapabilities.build.level).toBe("edit");
    const responder = presetForLevel({ level: "operate", registry: all });
    expect(responder.capabilityIds).toContain("healthcheck.operateChecks");
    expect(responder.capabilityIds).not.toContain("healthcheck.build");
  });
});
