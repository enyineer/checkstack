import { describe, expect, it } from "bun:test";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { healthCheckResourceTypes } from "@checkstack/healthcheck-common";
import { createCheckDeletedListener } from "./check-deleted-listener";

/** Two checks with an open anomaly and stored settings each. */
function harness() {
  const anomalies = new Set(["check-1", "check-2"]);
  const settings = new Set(["check-1", "check-2"]);
  let invalidated = 0;
  const listener = createCheckDeletedListener({
    removeAnomalies: async ({ configurationId }) => void anomalies.delete(configurationId),
    removeCheckData: async ({ configurationId }) => void settings.delete(configurationId),
    invalidateBaselines: async () => ++invalidated,
  });
  return { anomalies, settings, listener, invalidated: () => invalidated };
}

describe("anomaly resourceDeleted listener", () => {
  it("removes exactly the data of the deleted check, and is idempotent", async () => {
    const h = harness();
    const payload = { resourceType: healthCheckResourceTypes.configuration, ids: ["check-1"] };
    await h.listener(payload);
    await h.listener(payload);
    expect([...h.anomalies]).toEqual(["check-2"]);
    expect([...h.settings]).toEqual(["check-2"]);
    expect(h.invalidated()).toBeGreaterThan(0);
  });

  it("ignores other resource types", async () => {
    const h = harness();
    await h.listener({ resourceType: catalogResourceTypes.system, ids: ["check-1"] });
    expect(h.anomalies.size).toBe(2);
    expect(h.settings.size).toBe(2);
    expect(h.invalidated()).toBe(0);
  });
});
