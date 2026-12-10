import { describe, expect, it } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import {
  createSubscriptionFactory,
  defineNotificationTarget,
} from "@checkstack/notification-common";
import { createSubscriptionSpecContributions } from "./subscription-spec-contributions";

const systemTarget = defineNotificationTarget<{ id: string }>({
  pluginMetadata: { pluginId: "catalog" },
  localId: "system",
  resourceKind: "system",
  keyOf: (resource) => resource.id,
  labelOf: (resource) => resource.id,
});

const specOf = ({ pluginId }: { pluginId: string }) =>
  createSubscriptionFactory({ pluginId }).defineSubscription({
    localId: "system",
    target: systemTarget,
    display: { title: "Demo", description: "Demo spec", iconName: "Heart" },
  });

const handle = ({ pluginId }: { pluginId: string }) => {
  const contributions = createSubscriptionSpecContributions();
  return {
    contributions,
    point: contributions.extensionPoint({
      plugin: { pluginId },
    }),
  };
};

describe("subscription spec contributions", () => {
  it("holds specs until the platform flushes them, then persists them", async () => {
    const { contributions, point } = handle({ pluginId: "demo" });
    point.registerSubscriptionSpec(specOf({ pluginId: "demo" }));

    const persisted: string[] = [];
    await contributions.flush({
      persist: async (record) => {
        persisted.push(record.specId);
      },
      logger: createMockLogger(),
    });

    expect(persisted).toEqual(["demo.system"]);
  });

  it("persists a spec contributed after the flush immediately", async () => {
    const { contributions, point } = handle({ pluginId: "late" });
    const persisted: string[] = [];
    await contributions.flush({
      persist: async (record) => {
        persisted.push(record.specId);
      },
      logger: createMockLogger(),
    });

    point.registerSubscriptionSpec(specOf({ pluginId: "late" }));
    await Promise.resolve();

    expect(persisted).toEqual(["late.system"]);
  });

  it("rejects a spec whose owner is not the calling plugin", () => {
    const { point } = handle({ pluginId: "demo" });
    expect(() =>
      point.registerSubscriptionSpec(specOf({ pluginId: "someone-else" })),
    ).toThrow(/does not own/);
  });
});
