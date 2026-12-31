import { describe, expect, it } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { createResourceDeletedListener } from "./resource-deleted-listener";

/** In-memory acks + snoozes with the contract of `store.deleteForSystem` / `service.forgetSystem`. */
function createTriageState() {
  const acks = new Set(["s1", "s2", "s3"]);
  const snoozes = [
    { userId: "u1", systemId: "s1" },
    { userId: "u2", systemId: "s1" },
    { userId: "u1", systemId: "s2" },
    { userId: "u1", systemId: "s3" },
  ];
  return {
    acks,
    snoozes,
    forgetSystem: async ({ systemId }: { systemId: string }) => {
      acks.delete(systemId);
      for (let i = snoozes.length - 1; i >= 0; i--) {
        if (snoozes[i]?.systemId === systemId) snoozes.splice(i, 1);
      }
    },
  };
}

describe("triage resourceDeleted listener", () => {
  it("forgets exactly the acknowledgements and snoozes of the deleted ids", async () => {
    const state = createTriageState();
    const listener = createResourceDeletedListener({
      forgetSystem: state.forgetSystem,
      logger: createMockLogger(),
    });

    await listener({ resourceType: "catalog.system", ids: ["s1", "s2"] });

    expect([...state.acks]).toEqual(["s3"]);
    expect(state.snoozes).toEqual([{ userId: "u1", systemId: "s3" }]);
  });

  it("is idempotent: a second identical delivery changes nothing", async () => {
    const state = createTriageState();
    const listener = createResourceDeletedListener({
      forgetSystem: state.forgetSystem,
      logger: createMockLogger(),
    });
    const payload = { resourceType: "catalog.system", ids: ["s1"] };

    await listener(payload);
    const acksAfterFirst = [...state.acks];
    const snoozesAfterFirst = structuredClone(state.snoozes);
    await listener(payload);

    expect([...state.acks]).toEqual(acksAfterFirst);
    expect(state.snoozes).toEqual(snoozesAfterFirst);
    expect(acksAfterFirst).toEqual(["s2", "s3"]);
  });
});
