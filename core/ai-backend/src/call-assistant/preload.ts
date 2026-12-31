import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import type { CacheProvider } from "@checkstack/cache-api";
import {
  CALL_FACT_KEYS,
  extractErrorMessage,
  type CallFacts,
} from "@checkstack/common";
import { z } from "zod";
import type { CallTrace } from "./trace";

/**
 * Reads what nearly every question on a call needs BEFORE the model is asked,
 * so most answers take one request. Which tools those are is data: a read
 * tool says in its `ai` metadata which call fact fills which input
 * (`callAssistantFacts`). The tools run as the person on the call, exactly like
 * a lookup the model asks for, so a person who may not read something simply
 * gets nothing. A read that is late or fails is left out: the model can still
 * ask for it.
 */

/** How long a turn waits for all reads together. */
export const PRELOAD_TIMEOUT_MS = 1500;
/** How long what was read is reused on the same call. */
export const PRELOAD_REUSE_MS = 60_000;
/** Most tools read ahead, so the prompt stays small. */
const MAX_PRELOADS = 4;

export interface PreloadedLookup {
  toolName: string;
  /** What the model would have received from the tool. */
  output: unknown;
}

const StoredSchema = z.record(
  z.string(),
  z.object({ at: z.number(), input: z.string(), value: z.unknown() }),
);
type Stored = z.infer<typeof StoredSchema>;

/** The cache of one person on one call: nobody else's reads are ever in it. */
export function preloadCacheKey({
  callId,
  userId,
}: {
  callId: string;
  userId: string;
}): string {
  return `call-facts:${encodeURIComponent(callId)}:${encodeURIComponent(userId)}`;
}

const LookupItemSchema = z.record(z.string(), z.unknown());

/** The id of the ONE item whose name is exactly `name`, ignoring case. */
function exactMatch({
  output,
  lookup,
  name,
}: {
  output: unknown;
  lookup: NonNullable<RegisteredAiTool["callAssistantNameLookup"]>;
  name: string;
}): string | undefined {
  const parsed = LookupItemSchema.safeParse(output);
  const items = z
    .array(LookupItemSchema)
    .safeParse(parsed.success ? parsed.data[lookup.items] : undefined);
  if (!items.success) return;
  const wanted = name.trim().toLowerCase();
  const found = items.data.filter((item) => {
    const value = item[lookup.name];
    return typeof value === "string" && value.trim().toLowerCase() === wanted;
  });
  const id = found.length === 1 ? found[0]![lookup.id] : undefined;
  return typeof id === "string" && id !== "" ? id : undefined;
}

/** Resolves when the time for all reads is up, or the turn is cut off. */
function createDeadline({
  timeoutMs,
  signal,
}: {
  timeoutMs: number;
  signal: AbortSignal;
}): { late: Promise<"late">; clear: () => void } {
  const { promise, resolve } = Promise.withResolvers<"late">();
  const expire = () => resolve("late");
  const timer = setTimeout(expire, timeoutMs);
  signal.addEventListener("abort", expire, { once: true });
  return {
    late: promise,
    clear: () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", expire);
    },
  };
}

export async function preloadLookups({
  offered,
  facts,
  variables,
  execute,
  trace,
  cache,
  cacheKey,
  signal,
  timeoutMs = PRELOAD_TIMEOUT_MS,
  now = Date.now,
}: {
  offered: readonly RegisteredAiTool[];
  facts: CallFacts;
  variables: Readonly<Record<string, string>>;
  /** Runs one tool as the person, with the tool budget and the audit log. */
  execute: (args: {
    tool: RegisteredAiTool;
    input: Record<string, string>;
  }) => Promise<{ output: unknown; modelOutput: unknown }>;
  trace: CallTrace;
  cache?: Pick<CacheProvider, "get" | "set">;
  cacheKey?: string;
  signal: AbortSignal;
  timeoutMs?: number;
  now?: () => number;
}): Promise<{ facts: CallFacts; lookups: PreloadedLookup[] }> {
  const stored: Stored = {};
  if (cache && cacheKey) {
    try {
      const found = StoredSchema.safeParse(await cache.get({ key: cacheKey }));
      for (const [tool, entry] of Object.entries(found.data ?? {}))
        if (now() - entry.at < PRELOAD_REUSE_MS) stored[tool] = entry;
    } catch {
      // A cache that is down only costs reading again.
    }
  }
  let added = false;

  const deadline = createDeadline({ timeoutMs, signal });
  /** One read, from the cache or the tool; undefined when it gave nothing. */
  async function read<T>({
    tool,
    input,
    pick,
  }: {
    tool: RegisteredAiTool;
    input: Record<string, string>;
    /** What of the result is kept (and cached). */
    pick: (result: { output: unknown; modelOutput: unknown }) => T;
  }): Promise<{ value: unknown } | undefined> {
    const id = `preload-${tool.id}`;
    const asked = JSON.stringify(input);
    trace.toolStarted({ id, name: tool.id, beforeAnswer: true });
    const reused = stored[tool.id];
    if (reused?.input === asked) {
      trace.toolFinished({ id, name: tool.id });
      return { value: reused.value };
    }
    try {
      const result = await Promise.race([execute({ tool, input }), deadline.late]);
      if (result === "late") {
        trace.toolFinished({ id, name: tool.id, error: "Not done in time" });
        return;
      }
      const value = pick(result);
      if (value !== undefined) {
        stored[tool.id] = { at: now(), input: asked, value };
        added = true;
      }
      trace.toolFinished({ id, name: tool.id });
      return { value };
    } catch (error) {
      trace.toolFinished({
        id,
        name: tool.id,
        error: extractErrorMessage(error),
      });
      return;
    }
  }

  try {
    const known: CallFacts = { ...facts };
    for (const fact of CALL_FACT_KEYS) {
      if (known[fact]) continue;
      const tool = offered.find(
        (candidate) => candidate.callAssistantNameLookup?.fact === fact,
      );
      const lookup = tool?.callAssistantNameLookup;
      const name = lookup ? variables[lookup.variable]?.trim() : undefined;
      if (!tool || !lookup || !name) continue;
      const found = await read({
        tool,
        input: { [lookup.input]: name },
        pick: ({ output }) => exactMatch({ output, lookup, name }),
      });
      if (typeof found?.value === "string") known[fact] = found.value;
    }

    const wanted = offered
      .flatMap((tool) => {
        const inputs = Object.entries(tool.callAssistantFacts ?? {});
        const input = Object.fromEntries(
          inputs.flatMap(([key, fact]) =>
            known[fact] ? [[key, known[fact]]] : [],
          ),
        );
        return inputs.length > 0 && Object.keys(input).length === inputs.length
          ? [{ tool, input }]
          : [];
      })
      .toSorted((a, b) => a.tool.id.localeCompare(b.tool.id))
      .slice(0, MAX_PRELOADS);
    const results = await Promise.all(
      wanted.map(async ({ tool, input }) => {
        const found = await read({
          tool,
          input,
          pick: ({ modelOutput }) => modelOutput,
        });
        return found && found.value !== undefined
          ? [{ toolName: tool.id, output: found.value }]
          : [];
      }),
    );
    if (added && cache && cacheKey) {
      await cache
        .set({ key: cacheKey, value: stored, ttlMs: PRELOAD_REUSE_MS })
        .catch(() => {});
    }
    return { facts: known, lookups: results.flat() };
  } finally {
    deadline.clear();
  }
}
