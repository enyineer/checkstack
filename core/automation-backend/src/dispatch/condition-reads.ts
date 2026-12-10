/**
 * What a condition step read, recorded on its run step so a finished run can
 * be explained "as the step saw it" without keeping the whole run scope.
 *
 * The engine evaluates the guard against a read-tracking view of the scope
 * (`trackScopeReads`): a Proxy over the `health` / `variables` / `artifacts`
 * / `repeat` / `outcomes` subtrees that notes every path the evaluation actually reads,
 * including dynamic ones (`variables[trigger.payload.key]`, values handed to
 * filters) and skipping branches a short-circuit never reached. The
 * template engine reads members with plain property access and never copies
 * the scope, so the Proxy sees every read. It then copies just those values
 * into a sparse object, redacts
 * sensitive-looking keys the same way example values are redacted, and
 * stores it with the evaluation instant under the step's `resultPayload`
 * (which the run store also masks for run secrets). The trigger payload is
 * not recorded: it is already on the run row.
 */
import { z } from "zod";
import type {
  FilterRegistry,
  TemplateContext,
} from "@checkstack/template-engine";
import { extractErrorMessage } from "@checkstack/common";
import type { Condition } from "@checkstack/automation-common";
import { evaluateCondition } from "./condition";
import { redactSensitive } from "../explain/example-scope";

/** Key under the step's `resultPayload`. */
export const CONDITION_READ_KEY = "conditionRead";

/**
 * Scope roots worth recording; the trigger payload lives on the run row.
 * `outcomes` holds the pre-resolved outcome-condition snapshots; an outcome
 * leaf reads its whole entry, so the record keeps what the explanation needs.
 */
const RECORDED_ROOTS = [
  "health",
  "variables",
  "artifacts",
  "repeat",
  "outcomes",
] as const;

/** A recorded value larger than this (as JSON) is left out and listed. */
const MAX_VALUE_CHARS = 4000;
/** At most this many paths per condition. */
const MAX_PATHS = 50;

export const ConditionReadRecordSchema = z.object({
  /** ISO instant the condition was evaluated at (the `time` clock). */
  evaluatedAt: z.string(),
  /** Sparse copy of the scope: only the paths the condition read. */
  values: z.record(z.string(), z.unknown()),
  /** Paths left out because their value was too large. */
  omitted: z.array(z.string()).optional(),
  /**
   * The traced re-evaluation did not reproduce the step's verdict, so these
   * values may not be everything the real evaluation read.
   */
  traceMismatch: z.boolean().optional(),
});
export type ConditionReadRecord = z.infer<typeof ConditionReadRecordSchema>;

export interface ScopeReadTracker {
  /** Evaluate against this instead of the scope; it behaves identically. */
  view: Record<string, unknown>;
  /** The paths read so far (whole values for objects read as a unit). */
  paths: () => string[][];
}

const pathKey = (path: readonly string[]): string => JSON.stringify(path);

/** `inner` is `outer` or a path below it. */
function isUnder({
  inner,
  outer,
}: {
  inner: readonly string[];
  outer: readonly string[];
}): boolean {
  return inner.length >= outer.length && outer.every((s, i) => inner[i] === s);
}

/**
 * Wrap `scope` so every read under a recorded root is noted. A primitive (or
 * missing) member read is a leaf path. An array is recorded whole (filters
 * iterate it) and not wrapped. An object is wrapped so the reads below it are
 * noted; one whose keys are enumerated (a filter, JSON) is recorded whole, and
 * one read but never looked into (truthiness) is recorded whole at the end.
 * The same object at the same path always yields the same wrapper, so
 * identity comparisons evaluate as on the raw scope.
 */
export function trackScopeReads(
  scope: Record<string, unknown>,
): ScopeReadTracker {
  const recorded: string[][] = [];
  const touched = new Map<string, string[]>();
  const wrappers = new Map<string, { target: object; proxy: object }>();

  const wrap = (target: object, path: string[]): object => {
    const key = pathKey(path);
    const cached = wrappers.get(key);
    if (cached?.target === target) return cached.proxy;
    const proxy = new Proxy(target, {
      get(t, prop) {
        const value: unknown = Reflect.get(t, prop);
        if (typeof prop !== "string") return value;
        return noteRead({ owner: t, prop, value, path: [...path, prop] });
      },
      ownKeys(t) {
        recorded.push(path);
        return Reflect.ownKeys(t);
      },
    });
    wrappers.set(key, { target, proxy });
    return proxy;
  };

  const noteRead = ({
    owner,
    prop,
    value,
    path,
  }: {
    owner: object;
    prop: string;
    value: unknown;
    path: string[];
  }): unknown => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      recorded.push(path);
      return value;
    }
    // A Proxy must return a non-configurable, non-writable property as is.
    const descriptor = Reflect.getOwnPropertyDescriptor(owner, prop);
    if (descriptor && !descriptor.configurable && !descriptor.writable) {
      recorded.push(path);
      return value;
    }
    touched.set(pathKey(path), path);
    return wrap(value, path);
  };

  const roots: ReadonlySet<string> = new Set(RECORDED_ROOTS);
  const view = new Proxy(scope, {
    get(t, prop) {
      const value: unknown = Reflect.get(t, prop);
      if (typeof prop !== "string" || !roots.has(prop)) return value;
      return noteRead({ owner: t, prop, value, path: [prop] });
    },
  });

  return {
    view,
    paths: () => {
      const unexplored = [...touched.values()].filter(
        (object) => !recorded.some((leaf) => isUnder({ inner: leaf, outer: object })),
      );
      return [...recorded, ...unexplored];
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readPath({
  scope,
  path,
}: {
  scope: Record<string, unknown>;
  path: readonly string[];
}): unknown {
  let current: unknown = scope;
  for (const segment of path) {
    if (Array.isArray(current)) {
      current = current[Number(segment)];
    } else if (isRecord(current)) {
      current = current[segment];
    } else {
      return undefined;
    }
  }
  return current;
}

function writePath({
  target,
  path,
  value,
}: {
  target: Record<string, unknown>;
  path: readonly string[];
  value: unknown;
}): void {
  let current = target;
  for (const segment of path.slice(0, -1)) {
    const next = current[segment];
    if (!isRecord(next)) current[segment] = {};
    current = current[segment] as Record<string, unknown>;
  }
  current[path.at(-1)!] = value;
}

/**
 * Copy the values at the read paths out of the raw `scope`. A path whose prefix is
 * already recorded is covered by it; an unset path is left out (it reads as
 * unset again on explanation).
 */
export function recordConditionReads({
  paths: readPaths,
  scope,
  evaluatedAt,
}: {
  /** From `trackScopeReads(...).paths()` after evaluating the condition. */
  paths: readonly string[][];
  scope: Record<string, unknown>;
  evaluatedAt: Date;
}): ConditionReadRecord {
  const unique = new Map<string, string[]>();
  for (const path of readPaths) {
    unique.set(pathKey(path), path);
  }
  const sorted = [...unique.values()].toSorted((a, b) => a.length - b.length);
  const paths = sorted.slice(0, MAX_PATHS);

  const values: Record<string, unknown> = {};
  const recorded: string[][] = [];
  const omitted: string[] = sorted.slice(MAX_PATHS).map((path) => path.join("."));
  for (const path of paths) {
    const covered = recorded.some((done) =>
      done.every((segment, i) => path[i] === segment),
    );
    if (covered) continue;
    const value = readPath({ scope, path });
    if (value === undefined) continue;
    const json = JSON.stringify(value);
    if (json === undefined) continue;
    if (json.length > MAX_VALUE_CHARS) {
      omitted.push(path.join("."));
      continue;
    }
    writePath({ target: values, path, value: JSON.parse(json) as unknown });
    recorded.push(path);
  }
  return {
    evaluatedAt: evaluatedAt.toISOString(),
    values: redactSensitive({ value: values }),
    ...(omitted.length > 0 ? { omitted } : {}),
  };
}

/** The recorded reads on a step's `resultPayload`, when there are any. */
export function readConditionRecord(
  resultPayload: Record<string, unknown> | undefined,
): ConditionReadRecord | undefined {
  const parsed = ConditionReadRecordSchema.safeParse(
    resultPayload?.[CONDITION_READ_KEY],
  );
  return parsed.success ? parsed.data : undefined;
}

/**
 * Build the record for a guard that FAILED on the raw scope. The raw
 * evaluation is the authoritative verdict; this re-evaluates the condition
 * through a read-tracking view with the same `now` purely to collect paths
 * (sync and pure, so cheap). If the traced verdict disagrees (or throws), the
 * paths are still recorded but flagged `traceMismatch`, and `mismatch` says
 * why so the caller can log it.
 */
export function traceFailedCondition({
  condition,
  scope,
  filters,
  evaluatedAt,
}: {
  condition: Condition;
  scope: Record<string, unknown>;
  filters: FilterRegistry;
  evaluatedAt: Date;
}): { record: ConditionReadRecord; mismatch?: string } {
  const tracker = trackScopeReads(scope);
  let mismatch: string | undefined;
  try {
    const traced = evaluateCondition(
      condition,
      tracker.view as TemplateContext,
      filters,
      { now: evaluatedAt },
    );
    if (traced) mismatch = "the traced re-evaluation held";
  } catch (error) {
    mismatch = `the traced re-evaluation threw: ${extractErrorMessage(error)}`;
  }
  const record = recordConditionReads({
    paths: tracker.paths(),
    scope,
    evaluatedAt,
  });
  return mismatch === undefined
    ? { record }
    : { record: { ...record, traceMismatch: true }, mismatch };
}
