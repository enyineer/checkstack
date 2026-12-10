import { describe, expect, test } from "bun:test";
import { InMemoryCachePlugin } from "../plugins/cache-memory-backend/src/plugin.ts";
import { RedisCachePlugin } from "../plugins/cache-redis-backend/src/plugin.ts";
import { InMemoryQueuePlugin } from "../plugins/queue-memory-backend/src/plugin.ts";
import { BullMQPlugin } from "../plugins/queue-bullmq-backend/src/plugin.ts";
import { findabilitySettings } from "../core/navigation-common/src/findability-settings.ts";
import { queueLagThresholds } from "../core/queue-common/src/lag-thresholds.ts";

/**
 * Registry ids and settings ids are PERSISTED: stored rows (the active queue /
 * cache pointer, findability settings, queue lag thresholds) point at them. A
 * change here orphans data, so it needs a forward-only migration, never an
 * edit of this snapshot.
 */
describe("registry and settings id stability", () => {
  test("queue and cache plugin ids", () => {
    expect(new InMemoryQueuePlugin().id).toBe("memory");
    expect(new BullMQPlugin(undefined).id).toBe("bullmq");
    expect(new InMemoryCachePlugin().id).toBe("memory");
    expect(new RedisCachePlugin(undefined).id).toBe("redis");
  });

  test("queue and cache plugin config versions are still at v1", () => {
    expect(new InMemoryQueuePlugin().config.version).toBe(1);
    expect(new BullMQPlugin(undefined).config.version).toBe(1);
    expect(new InMemoryCachePlugin().config.version).toBe(1);
    expect(new RedisCachePlugin(undefined).config.version).toBe(1);
  });

  test("settings ids and procedure names", () => {
    expect(findabilitySettings.id).toBe("findability-settings");
    expect(findabilitySettings.names).toEqual({
      get: "getFindabilitySettings",
      update: "setFindabilitySettings",
    });
    expect(queueLagThresholds.id).toBe("queue:lag-thresholds");
  });
});
