import { createHash } from "node:crypto";
import { and, eq, inArray, lt, notExists, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { StorageService } from "@checkstack/storage-backend-api";
import type { TtsResult } from "@checkstack/voice-backend-api";
import { ttsClipPins, ttsClips } from "../schema";
import type * as schema from "../schema";

type Db = SafeDatabase<typeof schema>;

/** The storage namespace the audio of the clips lives in (small objects: a few KB to a few hundred KB). */
export const TTS_CLIPS_NAMESPACE = "voice-tts-clips";

/** A clip that no call used for this long and no flow pins is dropped from the cache. */
export const CLIP_IDLE_MS = 14 * 24 * 3_600_000;
/** Reading a clip refreshes its last use, at most this often per clip. */
const TOUCH_AFTER_MS = 3_600_000;
/** A chunk of a few words is far below this; a bigger object is not one of ours. */
const MAX_CLIP_BYTES = 4 * 1024 * 1024;

/**
 * Stable cache key of one chunk: engine, voice, locale, the normalized text and
 * (when it is not normal) the speed hashed together. At the normal speed the
 * speed is left out, so clips stored before speeds existed stay valid.
 */
export function ttsClipKey({
  engineId,
  voice,
  locale,
  normalizedText,
  speed,
}: {
  engineId: string;
  voice: string;
  locale: string;
  normalizedText: string;
  speed?: number;
}): string {
  const parts = [engineId, voice, locale, normalizedText];
  return `clip:${createHash("sha256")
    .update(
      JSON.stringify(
        speed === undefined || speed === 1 ? parts : [...parts, speed],
      ),
    )
    .digest("hex")}`;
}

export interface ClipStore {
  /** Whether the shared storage can hold clips right now (cached briefly). */
  ready(): Promise<boolean>;
  get(args: { key: string }): Promise<TtsResult | undefined>;
  put(args: {
    key: string;
    result: TtsResult;
    engineId: string;
    voice: string;
  }): Promise<void>;
  /** Whether a clip with this key is stored (no audio read). */
  has(args: { key: string }): Promise<boolean>;
  /** Make `keys` the clips `owner` (a call flow) pins; everything it pinned before is released. */
  pin(args: { owner: string; keys: readonly string[] }): Promise<void>;
  /** Release every pin of `owner` (its flow was deleted). */
  unpin(args: { owner: string }): Promise<void>;
  /** Owners that still have pins, to find the flows that no longer exist. */
  pinnedOwners(): Promise<string[]>;
  /** Drop unpinned clips idle for {@link CLIP_IDLE_MS}. Their audio is removed by the storage clean-up. Returns the count. */
  sweep(args: { now: Date }): Promise<number>;
  /** Every audio checksum the index still references (the storage namespace's `listReferenced`). */
  referencedSha256(): Promise<string[]>;
}

type Storage = Pick<StorageService, "getNamespaceState" | "put" | "getBytes">;

export function createClipStore({
  db,
  storage,
  now = Date.now,
}: {
  db: Db;
  storage: Storage;
  now?: () => number;
}): ClipStore {
  let readyAt = 0;
  let readyValue = false;
  const touched = new Map<string, number>();

  return {
    async ready() {
      if (now() - readyAt < 30_000) return readyValue;
      readyValue = await storage
        .getNamespaceState({ namespace: TTS_CLIPS_NAMESPACE })
        .then(
          (state) => state.state === "ready",
          () => false,
        );
      readyAt = now();
      return readyValue;
    },

    async get({ key }) {
      const [row] = await db
        .select()
        .from(ttsClips)
        .where(eq(ttsClips.key, key));
      if (!row) return;
      const audio = await storage.getBytes({
        namespace: TTS_CLIPS_NAMESPACE,
        sha256: row.audioSha256,
        maxBytes: MAX_CLIP_BYTES,
      });
      // The index outlived its object (a clean-up raced a reader): a miss, re-synthesized.
      if (!audio) return;
      const last = touched.get(key) ?? 0;
      if (now() - last > TOUCH_AFTER_MS) {
        touched.set(key, now());
        await db
          .update(ttsClips)
          .set({ lastUsedAt: new Date(now()) })
          .where(eq(ttsClips.key, key));
      }
      return { audio, format: row.format, durationMs: row.durationMs };
    },

    async has({ key }) {
      const [row] = await db
        .select({ key: ttsClips.key })
        .from(ttsClips)
        .where(eq(ttsClips.key, key));
      return row !== undefined;
    },

    async put({ key, result, engineId, voice }) {
      const sha256 = createHash("sha256").update(result.audio).digest("hex");
      await storage.put({
        namespace: TTS_CLIPS_NAMESPACE,
        sha256,
        size: result.audio.byteLength,
        contentType: "application/octet-stream",
        body: result.audio,
      });
      const at = new Date(now());
      await db
        .insert(ttsClips)
        .values({
          key,
          audioSha256: sha256,
          format: result.format,
          durationMs: result.durationMs,
          engineId,
          voice,
          lastUsedAt: at,
        })
        .onConflictDoUpdate({
          target: ttsClips.key,
          set: {
            audioSha256: sha256,
            format: result.format,
            durationMs: result.durationMs,
            lastUsedAt: at,
          },
        });
    },

    async pin({ owner, keys }) {
      await db.transaction(async (tx) => {
        await tx.delete(ttsClipPins).where(eq(ttsClipPins.owner, owner));
        if (keys.length > 0) {
          await tx
            .insert(ttsClipPins)
            .values([...new Set(keys)].map((key) => ({ owner, key })))
            .onConflictDoNothing();
        }
      });
    },

    async unpin({ owner }) {
      await db.delete(ttsClipPins).where(eq(ttsClipPins.owner, owner));
    },

    async pinnedOwners() {
      const rows = await db
        .selectDistinct({ owner: ttsClipPins.owner })
        .from(ttsClipPins);
      return rows.map((row) => row.owner);
    },

    async sweep({ now: at }) {
      const cutoff = new Date(at.getTime() - CLIP_IDLE_MS);
      const stale = await db
        .select({ key: ttsClips.key })
        .from(ttsClips)
        .where(
          and(
            lt(ttsClips.lastUsedAt, cutoff),
            notExists(
              db
                .select({ one: sql`1` })
                .from(ttsClipPins)
                .where(eq(ttsClipPins.key, ttsClips.key)),
            ),
          ),
        );
      if (stale.length === 0) return 0;
      await db.delete(ttsClips).where(
        inArray(
          ttsClips.key,
          stale.map((row) => row.key),
        ),
      );
      return stale.length;
    },

    async referencedSha256() {
      const rows = await db
        .selectDistinct({ sha: ttsClips.audioSha256 })
        .from(ttsClips);
      return rows.map((row) => row.sha);
    },
  };
}
