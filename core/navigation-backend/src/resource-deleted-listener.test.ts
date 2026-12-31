import { describe, expect, it } from "bun:test";
import { createResourceDeletedListener } from "./resource-deleted-listener";
import { createInMemoryNavigationStore } from "./testing/in-memory-store";

/** Three users: two on the environment that goes, one on another. */
async function setup() {
  const { store } = createInMemoryNavigationStore();
  for (const [userId, defaultEnvironmentId] of [
    ["u1", "env-gone"],
    ["u2", "env-gone"],
    ["u3", "env-stays"],
  ] as const) {
    await store.setPreferences({ userId, update: { defaultEnvironmentId } });
  }
  const defaults = () =>
    Promise.all(
      ["u1", "u2", "u3"].map(
        async (userId) => (await store.getPreferences({ userId }))?.defaultEnvironmentId,
      ),
    );
  return { listener: createResourceDeletedListener({ store }), defaults };
}

describe("navigation resourceDeleted listener", () => {
  it("clears exactly the defaults that name the deleted environment", async () => {
    const { listener, defaults } = await setup();
    await listener({ resourceType: "catalog.environment", ids: ["env-gone", "env-unused"] });
    expect(await defaults()).toEqual([null, null, "env-stays"]);
  });

  it("is idempotent, and ids nobody chose change nothing", async () => {
    const { listener, defaults } = await setup();
    const payload = { resourceType: "catalog.environment", ids: ["env-gone"] };
    await listener(payload);
    await listener(payload);
    await listener({ resourceType: "catalog.system", ids: ["sys-1"] });
    expect(await defaults()).toEqual([null, null, "env-stays"]);
  });
});
