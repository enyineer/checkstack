import { z } from "zod";
import type { AccessRule, IconName, PluginMetadata, ResourceType } from "@checkstack/common";

/**
 * Who may read a problem of a kind, declared by the kind (never by the
 * platform). Evaluated per kind against the caller:
 *
 * - `resource`: the caller must be able to READ the object `gateId(key)` names
 *   of `resourceType` (global `rule`, or a team grant on that object).
 * - `rule`: the caller must hold the global `rule` (admin-only kinds).
 * - `all`: every listed gate must pass (e.g. the anomaly rule AND the system).
 *
 * A service principal reads everything.
 */
export type ProblemGate =
  | { by: "resource"; resourceType: ResourceType; rule: AccessRule }
  | { by: "rule"; rule: AccessRule }
  | { all: readonly ProblemGate[] };

/** Every access rule a gate names (for the boot guard and default followers). */
export function gateRules({ gate }: { gate: ProblemGate }): AccessRule[] {
  if ("all" in gate) return gate.all.flatMap((sub) => gateRules({ gate: sub }));
  return [gate.rule];
}

/** Every resource type a gate checks object grants on. */
export function gateResourceTypes({ gate }: { gate: ProblemGate }): ResourceType[] {
  if ("all" in gate) {
    return gate.all.flatMap((sub) => gateResourceTypes({ gate: sub }));
  }
  return gate.by === "resource" ? [gate.resourceType] : [];
}

/** How a source tells the platform that the trouble is over. */
export type ProblemClear =
  /** The source reports `condition: "clear"` (a passing run, a reconnect). */
  | "edge"
  /**
   * The source only ever reports `bad` (spike events): the problem closes once
   * no bad report arrived for the recovery time.
   */
  | "quiet";

/** Evidence is a JSON object frozen at open, at close and kept as latest. */
export type ProblemEvidence = Record<string, unknown>;

/** A problem key is a JSON object; equal keys are the same problem thread. */
export type ProblemKey = Record<string, unknown>;

export interface ProblemKindInput<TKey extends ProblemKey, TEvidence extends ProblemEvidence> {
  /** Id within the plugin (no dots). The kind id is `<pluginId>.<localId>`. */
  localId: string;
  /** Sentence-case name of the kind ("Health check failing"). */
  label: string;
  /** One sentence: what this kind of problem means. */
  description: string;
  /** Lucide icon name. */
  icon: IconName;
  /** Identity of one problem thread. Must include every dimension (system, environment, ...). */
  key: z.ZodType<TKey>;
  /** What the source knew when the problem opened / closed. */
  evidence: z.ZodType<TEvidence>;
  /** Who may read problems of this kind. */
  gate: ProblemGate;
  /** The object id the gate checks (a system id, a satellite id, ...). */
  gateId: (key: TKey) => string;
  /** The system the problem belongs to (system tab, deletion with the system). Omit for kinds without a system. */
  systemId?: (key: TKey) => string | null;
  /**
   * The environment the problem belongs to, or `null` when it is not tied to
   * one. Defaults to `key.environmentId` when the key has that string field.
   */
  environmentId?: (key: TKey) => string | null;
  recovery: {
    /** Default recovery time R in ms; a source may override it per report. */
    defaultMs: number;
    /** How the source signals the end. Default `edge`. */
    clear?: ProblemClear;
  };
  /** Advanced: a fixed flap lookback W instead of max(1 h, 4 R). */
  flap?: { lookbackMs?: number };
  /**
   * Admin-only kinds: holders of the gate's rules receive the notifications
   * even without a follow (unless they muted it).
   */
  defaultFollowers?: "gate-rule-holders";
  /** Send a message when the severity goes down (default: no). */
  notifyOnDeescalate?: boolean;
}

/**
 * A kind of problem, typed by its key and evidence. Build it with
 * {@link defineProblemKind} in the owning plugin's `*-common`, register it on
 * the backend `problemsExtensionPoint` and report with the returned handle.
 */
export interface ProblemKind<TKey extends ProblemKey, TEvidence extends ProblemEvidence> {
  readonly kindId: string;
  readonly ownerPluginId: string;
  readonly localId: string;
  readonly label: string;
  readonly description: string;
  readonly icon: IconName;
  readonly key: z.ZodType<TKey>;
  readonly evidence: z.ZodType<TEvidence>;
  readonly gate: ProblemGate;
  readonly recovery: { readonly defaultMs: number; readonly clear: ProblemClear };
  readonly flap: { readonly lookbackMs?: number };
  readonly defaultFollowers?: "gate-rule-holders";
  readonly notifyOnDeescalate: boolean;
  gateId(key: TKey): string;
  systemId(key: TKey): string | null;
  environmentId(key: TKey): string | null;
  /** Canonical, order-independent string of a key (the dedupe key). */
  dedupeKey(key: TKey): string;
}

/** Stable JSON: object keys sorted at every depth, so equal keys compare equal. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

function defaultEnvironmentId(key: ProblemKey): string | null {
  const value = key["environmentId"];
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** Highest recovery time a kind or source may ask for (24 h). */
export const MAX_RECOVERY_MS = 24 * 60 * 60_000;

/**
 * Define a kind of problem. The key, the evidence, `gateId` and the evidence
 * renderer are all typed from this one definition.
 *
 * ```ts
 * export const queueStuckProblem = defineProblemKind(pluginMetadata, {
 *   localId: "queue-stuck",
 *   label: "Queue stuck",
 *   description: "A queue has not drained for longer than its limit.",
 *   icon: "Hourglass",
 *   key: z.object({ queueId: z.string(), systemId: z.string(), environmentId: z.string().nullable() }),
 *   evidence: z.object({ depth: z.number(), oldestJobAgeSec: z.number() }),
 *   gate: { by: "resource", resourceType: catalogResourceTypes.system, rule: catalogAccess.system.read },
 *   gateId: (key) => key.systemId,
 *   systemId: (key) => key.systemId,
 *   recovery: { defaultMs: 5 * 60_000 },
 * });
 * ```
 */
export function defineProblemKind<TKey extends ProblemKey, TEvidence extends ProblemEvidence>(
  pluginMetadata: Pick<PluginMetadata, "pluginId">,
  input: ProblemKindInput<TKey, TEvidence>,
): ProblemKind<TKey, TEvidence> {
  if (input.localId.length === 0 || input.localId.includes(".")) {
    throw new Error(
      `Problem kind localId must be non-empty and contain no '.', got ${JSON.stringify(input.localId)}`,
    );
  }
  if (input.recovery.defaultMs < 0 || input.recovery.defaultMs > MAX_RECOVERY_MS) {
    throw new Error(
      `Problem kind ${input.localId}: recovery.defaultMs must be between 0 and ${MAX_RECOVERY_MS}`,
    );
  }
  const systemIdOf = input.systemId;
  const environmentIdOf = input.environmentId;
  return {
    kindId: `${pluginMetadata.pluginId}.${input.localId}`,
    ownerPluginId: pluginMetadata.pluginId,
    localId: input.localId,
    label: input.label,
    description: input.description,
    icon: input.icon,
    key: input.key,
    evidence: input.evidence,
    gate: input.gate,
    recovery: {
      defaultMs: input.recovery.defaultMs,
      clear: input.recovery.clear ?? "edge",
    },
    flap: { ...input.flap },
    ...(input.defaultFollowers ? { defaultFollowers: input.defaultFollowers } : {}),
    notifyOnDeescalate: input.notifyOnDeescalate ?? false,
    gateId: input.gateId,
    systemId: (key) => (systemIdOf ? systemIdOf(key) : null),
    environmentId: (key) =>
      environmentIdOf ? environmentIdOf(key) : defaultEnvironmentId(key),
    dedupeKey: (key) => canonicalJson(key),
  };
}

/**
 * A problem kind with its key and evidence types erased, for the registry that
 * holds kinds of many shapes. Every function parses its input with the kind's
 * own schema first, so erasing the type drops no check.
 */
export interface ErasedProblemKind {
  readonly kindId: string;
  readonly ownerPluginId: string;
  readonly label: string;
  readonly description: string;
  readonly icon: IconName;
  readonly gate: ProblemGate;
  readonly recovery: { readonly defaultMs: number; readonly clear: ProblemClear };
  readonly flap: { readonly lookbackMs?: number };
  readonly defaultFollowers?: "gate-rule-holders";
  readonly notifyOnDeescalate: boolean;
  /** Parse a key; throws a readable error on a wrong shape. */
  parseKey(key: unknown): ProblemKey;
  /** Parse evidence; throws a readable error on a wrong shape. */
  parseEvidence(evidence: unknown): ProblemEvidence;
  /** Ids derived from an already parsed key. */
  describeKey(key: ProblemKey): {
    dedupeKey: string;
    gateId: string;
    systemId: string | null;
    environmentId: string | null;
  };
}

/** The ONE place a kind's types are erased (registry boundary). */
export function eraseProblemKind<TKey extends ProblemKey, TEvidence extends ProblemEvidence>(
  kind: ProblemKind<TKey, TEvidence>,
): ErasedProblemKind {
  const parseKey = (key: unknown): TKey => {
    const parsed = kind.key.safeParse(key);
    if (!parsed.success) {
      throw new Error(`Invalid key for problem kind ${kind.kindId}: ${parsed.error.message}`);
    }
    return parsed.data;
  };
  return {
    kindId: kind.kindId,
    ownerPluginId: kind.ownerPluginId,
    label: kind.label,
    description: kind.description,
    icon: kind.icon,
    gate: kind.gate,
    recovery: kind.recovery,
    flap: kind.flap,
    ...(kind.defaultFollowers ? { defaultFollowers: kind.defaultFollowers } : {}),
    notifyOnDeescalate: kind.notifyOnDeescalate,
    parseKey,
    parseEvidence: (evidence) => {
      const parsed = kind.evidence.safeParse(evidence);
      if (!parsed.success) {
        throw new Error(
          `Invalid evidence for problem kind ${kind.kindId}: ${parsed.error.message}`,
        );
      }
      return parsed.data;
    },
    describeKey: (rawKey) => {
      const key = parseKey(rawKey);
      return {
        dedupeKey: kind.dedupeKey(key),
        gateId: kind.gateId(key),
        systemId: kind.systemId(key),
        environmentId: kind.environmentId(key),
      };
    },
  };
}

/** Alias kept small for docs: the key type of a kind. */
export type ProblemKeyOf<K> = K extends ProblemKind<infer TKey, infer _TEvidence> ? TKey : never;
/** The evidence type of a kind. */
export type ProblemEvidenceOf<K> = K extends ProblemKind<infer _TKey, infer TEvidence>
  ? TEvidence
  : never;

/** Zod schema for a key or evidence object on the wire. */
export const JsonObjectSchema = z.record(z.string(), z.unknown());
