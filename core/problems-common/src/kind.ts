import { declaringPluginId } from "@checkstack/common";
import { z } from "zod";
import type {
  AccessRule,
  PluginIcon,
  PluginMetadata,
  ResourceType,
  Text,
  Versioned,
} from "@checkstack/common";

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
  /** The owning plugin (its `pluginMetadata`): the kind id is `<pluginId>.<localId>`. */
  plugin: Pick<PluginMetadata, "pluginId">;
  /** Id within the plugin (no dots). The kind id is `<pluginId>.<id>`. */
  id: string;
  /** Sentence-case name of the kind ("Health check failing"). */
  label: Text;
  /** One sentence: what this kind of problem means. */
  description: Text;
  /** Icon name, or the plugin's own `{ svg }` / `{ url }` logo. */
  icon: PluginIcon;
  /**
   * Identity of one problem thread. Must include every dimension (system,
   * environment, ...). Stored with every problem, so it is {@link Versioned}:
   * a stored key of an older version is migrated when it is read back.
   */
  key: Versioned<TKey>;
  /**
   * What the source knew when the problem opened / closed. Stored, so
   * {@link Versioned} like the key; stored evidence is migrated to the current
   * version when a report arrives and when it is read.
   */
  evidence: Versioned<TEvidence>;
  /**
   * The string that makes two keys the SAME problem thread (the dedupe key,
   * stored on the problem and unique per kind while it is open). Default:
   * {@link canonicalJson} of the key, which means adding a field to the key
   * changes the dedupe key and orphans open problems. When you evolve the key
   * shape, supply this and keep returning the string the old shape produced
   * for the same thread. It MUST stay stable for the life of a kind.
   */
  dedupeKey?: (key: TKey) => string;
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
  readonly id: string;
  readonly ownerPluginId: string;
  readonly localId: string;
  readonly label: Text;
  readonly description: Text;
  readonly icon: PluginIcon;
  readonly key: Versioned<TKey>;
  readonly evidence: Versioned<TEvidence>;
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

/**
 * Stable JSON: object keys sorted at every depth, so equal keys compare equal.
 *
 * @public A problem kind that migrates its keys rebuilds the older dedupe key with it.
 */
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
 * export const queueStuckProblem = defineProblemKind({
 *   plugin: pluginMetadata,
 *   id: "queue-stuck",
 *   label: "Queue stuck",
 *   description: "A queue has not drained for longer than its limit.",
 *   icon: "Hourglass",
 *   key: new Versioned({
 *     version: 1,
 *     schema: z.object({ queueId: z.string(), systemId: z.string(), environmentId: z.string().nullable() }),
 *   }),
 *   evidence: new Versioned({
 *     version: 1,
 *     schema: z.object({ depth: z.number(), oldestJobAgeSec: z.number() }),
 *   }),
 *   gate: { by: "resource", resourceType: catalogResourceTypes.system, rule: catalogAccess.system.read },
 *   gateId: (key) => key.systemId,
 *   systemId: (key) => key.systemId,
 *   recovery: { defaultMs: 5 * 60_000 },
 * });
 * ```
 */
export function defineProblemKind<TKey extends ProblemKey, TEvidence extends ProblemEvidence>(
  input: ProblemKindInput<TKey, TEvidence>,
): ProblemKind<TKey, TEvidence> {
  const pluginId = declaringPluginId({
    plugin: input.plugin,
    what: "defineProblemKind",
    args: { id: input.id, recovery: input.recovery },
  });
  if (input.id.length === 0 || input.id.includes(".")) {
    throw new Error(
      `Problem kind id must be non-empty and contain no '.', got ${JSON.stringify(input.id)}`,
    );
  }
  if (input.recovery.defaultMs < 0 || input.recovery.defaultMs > MAX_RECOVERY_MS) {
    throw new Error(
      `Problem kind ${input.id}: recovery.defaultMs must be between 0 and ${MAX_RECOVERY_MS}`,
    );
  }
  const systemIdOf = input.systemId;
  const environmentIdOf = input.environmentId;
  const dedupeKeyOf = input.dedupeKey;
  return {
    id: `${pluginId}.${input.id}`,
    ownerPluginId: pluginId,
    localId: input.id,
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
    dedupeKey: (key) => (dedupeKeyOf ? dedupeKeyOf(key) : canonicalJson(key)),
  };
}

/**
 * A problem kind with its key and evidence types erased, for the registry that
 * holds kinds of many shapes. Every function parses its input with the kind's
 * own schema first, so erasing the type drops no check.
 */
export interface ErasedProblemKind {
  readonly id: string;
  readonly ownerPluginId: string;
  readonly label: Text;
  readonly description: Text;
  readonly icon: PluginIcon;
  readonly gate: ProblemGate;
  readonly recovery: { readonly defaultMs: number; readonly clear: ProblemClear };
  readonly flap: { readonly lookbackMs?: number };
  readonly defaultFollowers?: "gate-rule-holders";
  readonly notifyOnDeescalate: boolean;
  /** The current key schema version (stored with every new problem). */
  readonly keyVersion: number;
  /** The current evidence schema version (stored with every new report). */
  readonly evidenceVersion: number;
  /** Parse a CURRENT-version key; throws a readable error on a wrong shape. */
  parseKey(key: unknown): ProblemKey;
  /** Parse CURRENT-version evidence; throws a readable error on a wrong shape. */
  parseEvidence(evidence: unknown): ProblemEvidence;
  /** Migrate a stored key to the current version, then parse it. */
  readKey(args: { version: number; data: unknown }): Promise<ProblemKey>;
  /** Migrate stored evidence to the current version, then parse it. */
  readEvidence(args: { version: number; data: unknown }): Promise<ProblemEvidence>;
  /** Run only the migration chain (no validation) on stored evidence. */
  migrateEvidence(args: { version: number; data: unknown }): Promise<ProblemEvidence>;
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
    const parsed = kind.key.safeValidate(key);
    if (!parsed.success) {
      throw new Error(`Invalid key for problem kind ${kind.id}: ${parsed.error.message}`);
    }
    return parsed.data;
  };
  return {
    id: kind.id,
    ownerPluginId: kind.ownerPluginId,
    label: kind.label,
    description: kind.description,
    icon: kind.icon,
    gate: kind.gate,
    recovery: kind.recovery,
    flap: kind.flap,
    ...(kind.defaultFollowers ? { defaultFollowers: kind.defaultFollowers } : {}),
    notifyOnDeescalate: kind.notifyOnDeescalate,
    keyVersion: kind.key.version,
    evidenceVersion: kind.evidence.version,
    parseKey,
    readKey: ({ version, data }) => kind.key.parse({ version, data }),
    readEvidence: ({ version, data }) => kind.evidence.parse({ version, data }),
    migrateEvidence: async ({ version, data }) => {
      const migrated = await kind.evidence.migrateRecord({ version, data });
      return migrated.data as ProblemEvidence;
    },
    parseEvidence: (evidence) => {
      const parsed = kind.evidence.safeValidate(evidence);
      if (!parsed.success) {
        throw new Error(
          `Invalid evidence for problem kind ${kind.id}: ${parsed.error.message}`,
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
