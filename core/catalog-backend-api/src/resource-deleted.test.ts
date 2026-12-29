import { describe, expect, it } from "bun:test";
import { coreHooks } from "@checkstack/backend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { onCatalogResourceDeleted } from "./resource-deleted";

function subscribe(handler: (args: { id: string }) => Promise<void>) {
  const subscriptions: Array<{
    hook: { id: string };
    listener: (payload: never) => Promise<unknown>;
    options?: unknown;
  }> = [];
  onCatalogResourceDeleted({
    onHook: (subscription) => {
      subscriptions.push(subscription);
      return async () => {};
    },
    resourceType: catalogResourceTypes.system,
    workerGroup: "cleanup",
    handler,
  });
  const [subscription] = subscriptions;
  if (!subscription) throw new Error("not subscribed");
  return {
    ...subscription,
    deliver: (payload: { resourceType: string; ids: string[] }) =>
      subscription.listener(payload as never),
  };
}

describe("onCatalogResourceDeleted", () => {
  it("listens to the event that commits with the delete, once per cluster", () => {
    const { hook, options } = subscribe(async () => {});
    expect(hook.id).toBe(coreHooks.resourceDeleted.id);
    expect(coreHooks.resourceDeleted.outbox).toBe(true);
    expect(options).toEqual({
      mode: "work-queue",
      workerGroup: "cleanup",
      staleAfterSeconds: "never",
    });
  });

  it("handles every deleted resource of its type, and no other", async () => {
    const handled: string[] = [];
    const { deliver } = subscribe(async ({ id }) => void handled.push(id));
    await deliver({ resourceType: catalogResourceTypes.group, ids: ["g1"] });
    await deliver({ resourceType: catalogResourceTypes.system, ids: ["s1", "s2"] });
    expect(handled).toEqual(["s1", "s2"]);
  });

  it("runs an idempotent cleanup again when the event is delivered twice", async () => {
    const rows = new Set(["s1", "s2"]);
    const { deliver } = subscribe(async ({ id }) => void rows.delete(id));
    const event = { resourceType: catalogResourceTypes.system, ids: ["s1"] };
    await deliver(event);
    await deliver(event);
    expect([...rows]).toEqual(["s2"]);
  });

  it("reports a failed cleanup, so that it is delivered again", async () => {
    const { deliver } = subscribe(async () => {
      throw new Error("connection lost");
    });
    await expect(
      deliver({ resourceType: catalogResourceTypes.system, ids: ["s1"] }),
    ).rejects.toThrow("connection lost");
  });
});
