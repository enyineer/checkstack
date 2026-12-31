/**
 * Integration test (real Postgres) of the clip index and the pronunciation
 * table: the SQL (upsert, pins, idle sweep with a NOT EXISTS, unique word
 * ignoring case) is the risk, so mocks would prove nothing.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { CLIP_IDLE_MS, createClipStore, ttsClipKey } from "./clip-store";
import { createPronunciationService } from "./pronunciation-service";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);

function memoryStorage() {
  const objects = new Map<string, Uint8Array>();
  return {
    objects,
    getNamespaceState: async () => ({
      state: "ready" as const,
      sizeClass: "small" as const,
      adapterId: "memory",
    }),
    put: async ({ sha256, body }: { sha256: string; body: unknown }) => {
      objects.set(sha256, body as Uint8Array);
      return {} as never;
    },
    getBytes: async ({ sha256 }: { sha256: string }) => objects.get(sha256),
  };
}

const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const clip = (n: number) => ({
  audio: new Uint8Array([n, n, n]),
  format: "pcm_s16le_8k" as const,
  durationMs: 120,
});

describe.skipIf(!isIntegrationEnabled())(
  "tts clips and pronunciations on real Postgres",
  () => {
    let testDb: TestDb<typeof schema>;
    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
    });
    afterAll(async () => {
      await testDb.dispose();
    });
    afterEach(async () => {
      await testDb.pool.query(
        "DELETE FROM tts_clips; DELETE FROM tts_clip_pins; DELETE FROM voice_pronunciations",
      );
    });

    it("stores audio in the shared storage under its checksum, indexed by the clip key", async () => {
      const storage = memoryStorage();
      const store = createClipStore({ db: testDb.db, storage });
      const key = ttsClipKey({
        engineId: "kokoro",
        voice: "af_heart",
        locale: "en",
        normalizedText: "Press one.",
      });
      expect(await store.get({ key })).toBeUndefined();
      await store.put({
        key,
        result: clip(1),
        engineId: "kokoro",
        voice: "af_heart",
      });
      expect(storage.objects.has(sha(clip(1).audio))).toBe(true);
      const hit = await store.get({ key });
      expect([...hit!.audio]).toEqual([1, 1, 1]);
      expect(hit!.durationMs).toBe(120);
      expect(await store.has({ key })).toBe(true);
      // The same audio under another key shares one storage object.
      await store.put({
        key: `${key}2`,
        result: clip(1),
        engineId: "kokoro",
        voice: "am_michael",
      });
      expect(storage.objects.size).toBe(1);
      expect(await store.referencedSha256()).toEqual([sha(clip(1).audio)]);
    });

    it("a clip whose object the storage clean-up removed is a miss, not an error", async () => {
      const storage = memoryStorage();
      const store = createClipStore({ db: testDb.db, storage });
      await store.put({
        key: "clip:x",
        result: clip(2),
        engineId: "kokoro",
        voice: "v",
      });
      storage.objects.clear();
      expect(await store.get({ key: "clip:x" })).toBeUndefined();
    });

    it("a flow's pins replace each other, and an idle clip is dropped unless a flow pins it", async () => {
      const storage = memoryStorage();
      let now = Date.parse("2026-12-01T00:00:00Z");
      const store = createClipStore({ db: testDb.db, storage, now: () => now });
      for (const [key, n] of [
        ["clip:a", 1],
        ["clip:b", 2],
        ["clip:c", 3],
      ] as const) {
        await store.put({
          key,
          result: clip(n),
          engineId: "kokoro",
          voice: "v",
        });
      }
      await store.pin({ owner: "flow-1", keys: ["clip:a", "clip:b"] });
      await store.pin({ owner: "flow-1", keys: ["clip:a"] }); // the text changed: clip:b is released
      await store.pin({ owner: "flow-2", keys: ["clip:a"] });
      expect((await store.pinnedOwners()).toSorted()).toEqual([
        "flow-1",
        "flow-2",
      ]);

      now += CLIP_IDLE_MS + 1000;
      expect(await store.sweep({ now: new Date(now) })).toBe(2); // b (released) and c (never pinned)
      expect(await store.has({ key: "clip:a" })).toBe(true);
      expect(await store.has({ key: "clip:b" })).toBe(false);
      expect(await store.referencedSha256()).toEqual([sha(clip(1).audio)]);

      await store.unpin({ owner: "flow-1" });
      expect(await store.sweep({ now: new Date(now) })).toBe(0); // flow-2 still pins it
      await store.unpin({ owner: "flow-2" });
      expect(await store.sweep({ now: new Date(now) })).toBe(1);
    });

    it("a recently used clip is kept, and reading it refreshes its last use", async () => {
      const storage = memoryStorage();
      let now = Date.parse("2026-12-01T00:00:00Z");
      const store = createClipStore({ db: testDb.db, storage, now: () => now });
      await store.put({
        key: "clip:r",
        result: clip(5),
        engineId: "kokoro",
        voice: "v",
      });
      now += CLIP_IDLE_MS - 3_600_000 * 2;
      await store.get({ key: "clip:r" });
      now += 3_600_000 * 3; // idle since the read for 3 hours only
      expect(await store.sweep({ now: new Date(now) })).toBe(0);
    });

    it("pronunciations: one entry per word ignoring case, listed with the built-ins, cached across changes", async () => {
      const cache = new Map<string, unknown>();
      let changes = 0;
      const service = createPronunciationService({
        db: testDb.db,
        // The built-ins come from the installed engines (injected, none ship in the platform).
        builtIn: () => [{ word: "Kubernetes", kind: "respelling", value: "koo ber net eez" }],
        cache: {
          wrap: async <T>({
            key,
            loader,
          }: {
            key: string;
            loader: () => Promise<T>;
          }) => {
            if (!cache.has(key)) cache.set(key, await loader());
            return cache.get(key) as T;
          },
          invalidate: async ({ key }: { key: string }) =>
            void cache.delete(key),
        },
        onChanged: async () => void (changes += 1),
      });
      expect(await service.overrides()).toEqual([]);
      const added = await service.add({
        input: { word: "Grafana", kind: "respelling", value: "gra fah na" },
      });
      expect(changes).toBe(1);
      expect(await service.overrides()).toEqual([
        { word: "Grafana", kind: "respelling", value: "gra fah na" },
      ]);
      await expect(
        service.add({ input: { word: "GRAFANA", kind: "ipa", value: "x" } }),
      ).rejects.toThrow(/already has a pronunciation/);
      const updated = await service.update({
        id: added.id,
        input: { word: "Grafana", kind: "ipa", value: "ɡɹəfˈɑnə" },
      });
      expect(updated.kind).toBe("ipa");
      expect((await service.overrides())[0]?.value).toBe("ɡɹəfˈɑnə");
      const list = await service.list();
      expect(list.custom.map((entry) => entry.word)).toEqual(["Grafana"]);
      expect(list.builtIn.map((entry) => entry.word)).toContain("Kubernetes");
      await service.remove({ id: added.id });
      expect(await service.overrides()).toEqual([]);
      await expect(service.remove({ id: added.id })).rejects.toThrow();
      expect(changes).toBe(3);
    });
  },
);
