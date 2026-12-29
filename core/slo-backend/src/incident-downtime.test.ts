import { describe, expect, it, mock } from "bun:test";
import { createIncidentDowntimeListener } from "./incident-downtime";

describe("createIncidentDowntimeListener", () => {
  it("reconciles the affected systems and the ones the incident no longer affects", async () => {
    const reconcileIncidentDowntime = mock(async (_args: { systemId: string }) => {});
    const listener = createIncidentDowntimeListener({
      engine: { reconcileIncidentDowntime },
    });
    await listener({ systemIds: ["a"], removedSystemIds: ["b"] });
    await listener({ systemIds: ["c"] });
    expect(
      reconcileIncidentDowntime.mock.calls.map(([args]) => args.systemId),
    ).toEqual(["a", "b", "c"]);
  });
});
