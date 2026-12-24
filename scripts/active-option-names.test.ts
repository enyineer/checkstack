import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { registryEntryName } from "../core/common/src/registry-meta.ts";
import { InMemoryCachePlugin } from "../plugins/cache-memory-backend/src/plugin.ts";
import { RedisCachePlugin } from "../plugins/cache-redis-backend/src/plugin.ts";
import { BullMQPlugin } from "../plugins/queue-bullmq-backend/src/plugin.ts";
import { InMemoryQueuePlugin } from "../plugins/queue-memory-backend/src/plugin.ts";

/**
 * "Active provider: Unknown plugin" must not come back: the queue and cache
 * settings name what is in use, so every option that can be in use needs a
 * readable name.
 */
const queues = [new InMemoryQueuePlugin(), new BullMQPlugin(undefined)];
const caches = [new InMemoryCachePlugin(), new RedisCachePlugin(undefined)];

describe("the queue or cache in use has a readable name", () => {
  test("this test knows every queue and cache plugin", () => {
    const plugins = readdirSync(join(import.meta.dir, "../plugins"));
    const count = (pattern: RegExp) => plugins.filter((name) => pattern.test(name)).length;
    expect(count(/^queue-.*-backend$/)).toBe(queues.length);
    expect(count(/^cache-.*-backend$/)).toBe(caches.length);
  });

  for (const { kind, entries, missing } of [
    { kind: "queue", entries: queues, missing: "a queue that is not installed" },
    { kind: "cache", entries: caches, missing: "a cache that is not installed" },
  ]) {
    test(`every ${kind} option`, () => {
      for (const { id } of entries) {
        const name = registryEntryName({ id, entries, missing });
        expect(name).not.toBe(missing);
        expect(name).not.toBe(id);
        expect(name).toMatch(/^[A-Z].*\S/);
        expect(name).not.toMatch(/unknown|plugin/i);
      }
    });

    test(`a ${kind} that is gone never shows its id`, () => {
      expect(registryEntryName({ id: "acme.disk", entries, missing })).toBe(missing);
    });
  }
});
