import { describe, expect, it } from "bun:test";
import { entityTriggerPayload } from "@checkstack/automation-backend-api";
import { namedHealthPayloads } from "./automations";
import { healthEntity } from "./health-entity";

/**
 * `trigger.payload.systemName` is declared by the health triggers and used by
 * our own templates, but was never filled in, so every title read "System
 * <blank>".
 */
const changed = {
  kind: healthEntity.kind,
  id: "sys-1",
  prev: { status: "healthy", healthyChecks: 2, totalChecks: 2 },
  next: { status: "unhealthy", healthyChecks: 1, totalChecks: 2 },
  changedFields: ["status"],
  occurredAt: "2026-12-01T10:00:00.000Z",
} as unknown as Parameters<typeof entityTriggerPayload>[0]["changed"];

describe("health trigger payloads", () => {
  it("carry the system's name", async () => {
    const { triggers } = namedHealthPayloads({
      resolveSystemName: async ({ systemId }) => `Name of ${systemId}`,
    });
    expect(triggers.length).toBe(3);
    for (const trigger of triggers) {
      expect(await entityTriggerPayload({ trigger, changed })).toMatchObject({
        ok: true,
        payload: { systemId: "sys-1", systemName: "Name of sys-1" },
      });
    }
  });

  it("start the run without a name when the catalog does not answer", async () => {
    const { triggers } = namedHealthPayloads({
      resolveSystemName: () => Promise.reject(new Error("catalog is down")),
    });
    const result = await entityTriggerPayload({ trigger: triggers[0]!, changed });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.payload).not.toHaveProperty("systemName");
  });
});
