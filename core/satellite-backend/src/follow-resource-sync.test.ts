import { describe, expect, it, mock } from "bun:test";
import { createSatelliteFollowResourceSync } from "./follow-resource-sync";

describe("createSatelliteFollowResourceSync", () => {
  it("upserts and removes the satellite resource", async () => {
    const upsertNotificationResource = mock(async () => ({ success: true }));
    const removeNotificationResource = mock(async () => ({ removedFollows: 2 }));
    const sync = createSatelliteFollowResourceSync({
      notificationClient: { upsertNotificationResource, removeNotificationResource } as never,
      logger: { warn: () => {} },
    });
    await sync.upsert({ id: "s1", name: "eu-1" });
    await sync.remove({ id: "s1" });
    expect(upsertNotificationResource).toHaveBeenCalledWith({
      targetTypeId: "satellite.satellite",
      resource: { resourceKey: "s1", displayLabel: "eu-1" },
    });
    expect(removeNotificationResource).toHaveBeenCalledWith({
      targetTypeId: "satellite.satellite",
      resourceKey: "s1",
    });
  });

  it("logs instead of throwing", async () => {
    const warnings: string[] = [];
    const sync = createSatelliteFollowResourceSync({
      notificationClient: {
        upsertNotificationResource: async () => {
          throw new Error("down");
        },
        removeNotificationResource: async () => {
          throw new Error("down");
        },
      } as never,
      logger: { warn: (m) => warnings.push(m) },
    });
    await sync.upsert({ id: "s1", name: "x" });
    await sync.remove({ id: "s1" });
    expect(warnings).toHaveLength(2);
  });
});
