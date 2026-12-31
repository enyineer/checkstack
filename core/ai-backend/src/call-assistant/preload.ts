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
 * gets nothing. A read that fails is left out: the model can still ask for it.
 * A read that is late is left out of the request but keeps running: the model
 * that asks for the same thing gets that same read, and its result is stored
 * for the next turn.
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

const StoredSchema = z.object({
  at: z.number(),
  input: z.string(),
  value: z.unknown(),
});

/** What one run of a tool gave. */
export interface ReadResult {
  output: unknown;
  modelOutput: unknown;
}

/**
 * Reads under way in THIS process, so a second request for one does not start
 * it again. Pod-local bookkeeping only: another pod reads for itself, which is
 * slower and just as correct.
 */
export type RunningReads = Map<string, Promise<ReadResult>>;

/** One tool with one input, however its keys are ordered. */
export function readKey({
  toolName,
  input,
}: {
  toolName: string;
  input: unknown;
}): string {
  const given = z.record(z.string(), z.unknown()).safeParse(input);
  const sorted = Object.entries(given.data ?? {})
    .filter(([, value]) => value !== undefined && value !== null)
    .toSorted(([a], [b]) => a.localeCompare(b));
  return `${toolName} ${JSON.stringify(sorted)}`;
}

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
  running = new Map(),
}: {
  offered: readonly RegisteredAiTool[];
  facts: CallFacts;
  variables: Readonly<Record<string, string>>;
  /** Runs one tool as the person, with the tool budget and the audit log. */
  execute: (args: {
    tool: RegisteredAiTool;
    input: Record<string, string>;
  }) => Promise<ReadResult>;
  trace: CallTrace;
  cache?: Pick<CacheProvider, "get" | "set">;
  cacheKey?: string;
  signal: AbortSignal;
  timeoutMs?: number;
  now?: () => number;
  running?: RunningReads;
}): Promise<{
  facts: CallFacts;
  lookups: PreloadedLookup[];
  /** The reads this turn started or waits for, by {@link readKey}. */
  reads: RunningReads;
}> {
  const reads: RunningReads = new Map();
  const deadline = createDeadline({ timeoutMs, signal });

  /** What an earlier read of the same tool and input stored, while it is fresh. */
  async function storedRead({ key, asked }: { key: string; asked: string }) {
    try {
      const found = StoredSchema.safeParse(await cache?.get({ key }));
      const entry = found.data;
      return entry && entry.input === asked && now() - entry.at < PRELOAD_REUSE_MS
        ? entry
        : undefined;
    } catch {
      // A cache that is down only costs reading again.
      return;
    }
  }

  /** One read, from the cache or the tool; undefined when it gave nothing. */
  async function read<T>({
    tool,
    input,
    pick,
  }: {
    tool: RegisteredAiTool;
    input: Record<string, string>;
    /** What of the result is kept (and cached). */
    pick: (result: ReadResult) => T;
  }): Promise<{ value: unknown } | undefined> {
    const id = `preload-${tool.id}`;
    const asked = readKey({ toolName: tool.id, input });
    const key = cacheKey ? `${cacheKey}:${tool.id}` : undefined;
    trace.toolStarted({ id, name: tool.id, beforeAnswer: true });
    const reused = key ? await storedRead({ key, asked }) : undefined;
    if (reused) {
      trace.toolFinished({ id, name: tool.id });
      return { value: reused.value };
    }
    const shared = key ? `${key}:${asked}` : undefined;
    let pending = shared ? running.get(shared) : undefined;
    if (!pending) {
      pending = execute({ tool, input }).then(async (result) => {
        // Stored here, so a read that outlives its turn still counts.
        const value = pick(result);
        if (value !== undefined && key)
          await cache
            ?.set({
              key,
              value: { at: now(), input: asked, value },
              ttlMs: PRELOAD_REUSE_MS,
            })
            .catch(() => {});
        return result;
      });
      if (shared) {
        running.set(shared, pending);
        const done = () => running.delete(shared);
        void pending.then(done, done);
      }
    }
    // Nobody may be waiting for it anymore: its failure is not unhandled.
    void pending.catch(() => {});
    reads.set(asked, pending);
    try {
      const result = await Promise.race([pending, deadline.late]);
      if (result === "late") {
        trace.toolFinished({ id, name: tool.id, error: "Not done in time" });
        return;
      }
      trace.toolFinished({ id, name: tool.id });
      return { value: pick(result) };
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
    return { facts: known, lookups: results.flat(), reads };
  } finally {
    deadline.clear();
  }
}
