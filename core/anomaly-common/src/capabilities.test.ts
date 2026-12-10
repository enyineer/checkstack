import { describe, expect, test } from "bun:test";
import { presetForLevel, qualifyAccessRuleId, validateCapabilityRegistry, flattenAccessRules } from "@checkstack/common";
import { catalogCapabilities } from "@checkstack/catalog-common";
import { healthcheckCapabilities } from "@checkstack/healthcheck-common";
import { anomalyAccess } from "./access";
import { anomalyCapabilities } from "./capabilities";

const all = [...Object.values(catalogCapabilities), ...Object.values(healthcheckCapabilities), ...Object.values(anomalyCapabilities)];

describe("anomaly capabilities", () => {
  test("the registry validates with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities: all })).toEqual([]);
  });

  test("every access rule is claimed by exactly one capability", () => {
    const claimed = Object.values(anomalyCapabilities).flatMap((c) => c.ruleIds);
    const declared = flattenAccessRules(anomalyAccess).map((rule) =>
      qualifyAccessRuleId({ pluginId: "anomaly" }, rule),
    );
    expect([...claimed].toSorted()).toEqual([...declared].toSorted());
  });

  test("suppressing is the operate level and configuring is edit", () => {
    expect(anomalyCapabilities.handleAnomalies.level).toBe("operate");
    expect(anomalyCapabilities.configureAnomalies.level).toBe("edit");
    const responder = presetForLevel({ level: "operate", registry: all });
    expect(responder.capabilityIds).toContain("anomaly.handleAnomalies");
    expect(responder.capabilityIds).not.toContain("anomaly.configureAnomalies");
  });

  test("configuring anomaly detection needs to see health check configuration", () => {
    expect(anomalyCapabilities.configureAnomalies.requires).toContain(
      "healthcheck.viewConfigurations",
    );
  });
});
