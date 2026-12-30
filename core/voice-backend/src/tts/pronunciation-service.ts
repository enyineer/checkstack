import { eq, sql } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { notFound, type SafeDatabase } from "@checkstack/backend-api";
import type { CachedScope } from "@checkstack/cache-utils";
import type {
  BuiltInPronunciation,
  Pronunciation,
  PronunciationInput,
} from "@checkstack/voice-common";
import { voicePronunciations } from "../schema";
import type * as schema from "../schema";
import type { PronunciationOverride } from "@checkstack/voice-backend-api";

type Db = SafeDatabase<typeof schema>;

export interface PronunciationService {
  list(): Promise<{ custom: Pronunciation[]; builtIn: BuiltInPronunciation[] }>;
  add(args: { input: PronunciationInput }): Promise<Pronunciation>;
  update(args: {
    id: string;
    input: PronunciationInput;
  }): Promise<Pronunciation>;
  remove(args: { id: string }): Promise<void>;
  /** The overrides the speech engines apply (your own words only; the built-in ones are part of the normalizer). */
  overrides(): Promise<PronunciationOverride[]>;
}

type Row = typeof voicePronunciations.$inferSelect;

const toPronunciation = ({ row }: { row: Row }): Pronunciation => ({
  id: row.id,
  word: row.word,
  kind: row.kind,
  value: row.value,
  createdAt: row.createdAt.toISOString(),
});

const duplicate = ({ word }: { word: string }) =>
  new ORPCError("CONFLICT", {
    message: `"${word}" already has a pronunciation. Edit that one instead.`,
  });

function isUniqueViolation({ error }: { error: unknown }): boolean {
  const code = error as
    { code?: string; cause?: { code?: string } } | undefined;
  return code?.code === "23505" || code?.cause?.code === "23505";
}

/**
 * The built-in words as a person reads them: each once, although two voices may
 * know it, and an abbreviation as it is written ("H T T P" is how the engine
 * gets it, "HTTP" is the word).
 */
export function listedBuiltIns({
  entries,
}: {
  entries: readonly PronunciationOverride[];
}): BuiltInPronunciation[] {
  const byWord = new Map<string, BuiltInPronunciation>();
  for (const { word, kind, value } of entries) {
    const written = /^\p{L}(?: \p{L})+$/u.test(word)
      ? word.replaceAll(" ", "")
      : word;
    const key = written.toLowerCase();
    if (!byWord.has(key)) byWord.set(key, { word: written, kind, value });
  }
  return [...byWord.values()];
}

const OVERRIDES_KEY = "pronunciations";

export function createPronunciationService({
  db,
  cache,
  builtIn = () => [],
  onChanged = async () => {},
}: {
  /** The pronunciations the installed engines bring along (read only in the list). */
  builtIn?: () => readonly PronunciationOverride[];
  db: Db;
  /** The shared platform cache: every pod reads the same overrides, and a change clears them for all. */
  cache: Pick<CachedScope, "wrap" | "invalidate">;
  /** Called after any change (the prerendered prompts are rendered again). */
  onChanged?: () => Promise<void>;
}): PronunciationService {
  return {
    async list() {
      const rows = await db
        .select()
        .from(voicePronunciations)
        .orderBy(sql`lower(${voicePronunciations.word})`);
      return {
        custom: rows.map((row) => toPronunciation({ row })),
        builtIn: listedBuiltIns({ entries: builtIn() }),
      };
    },

    async add({ input }) {
      try {
        const [row] = await db
          .insert(voicePronunciations)
          .values(input)
          .returning();
        await cache.invalidate({ key: OVERRIDES_KEY });
        await onChanged();
        return toPronunciation({ row: row! });
      } catch (error) {
        if (isUniqueViolation({ error })) throw duplicate({ word: input.word });
        throw error;
      }
    },

    async update({ id, input }) {
      try {
        const [row] = await db
          .update(voicePronunciations)
          .set({ ...input, updatedAt: new Date() })
          .where(eq(voicePronunciations.id, id))
          .returning();
        if (!row) throw notFound({ what: "Pronunciation" });
        await cache.invalidate({ key: OVERRIDES_KEY });
        await onChanged();
        return toPronunciation({ row });
      } catch (error) {
        if (isUniqueViolation({ error })) throw duplicate({ word: input.word });
        throw error;
      }
    },

    async remove({ id }) {
      const removed = await db
        .delete(voicePronunciations)
        .where(eq(voicePronunciations.id, id))
        .returning({ id: voicePronunciations.id });
      if (removed.length === 0) throw notFound({ what: "Pronunciation" });
      await cache.invalidate({ key: OVERRIDES_KEY });
      await onChanged();
    },

    overrides() {
      return cache.wrap<PronunciationOverride[]>({
        key: OVERRIDES_KEY,
        loader: async () => {
          const rows = await db.select().from(voicePronunciations);
          return rows.map((row) => ({
            word: row.word,
            kind: row.kind,
            value: row.value,
          }));
        },
        ttlMs: 10 * 60_000,
      });
    },
  };
}
