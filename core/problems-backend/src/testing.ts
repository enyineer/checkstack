/**
 * Test harness for plugins that contribute to the problems platform (kinds,
 * link types, mute sources): the REAL lifecycle engine, store and outbox
 * dispatcher on a test database, with a clock you control. Use it in an
 * integration test (`*.it.test.ts`) to prove your wiring end to end, e.g.
 * "a problem that opens while my mute covers it sends nothing, and one
 * still-open when the mute ends".
 *
 * ```ts
 * const problemsDb = await withTestDb({ schema: problemsSchema, migrationsFolder: problemsMigrationsFolder });
 * const env = createProblemsTestEnv({ db: problemsDb.db, now });
 * const { kinds } = env.extensionPointsFor({ pluginId: "my-plugin" });
 * const handle = kinds.register({ kind: myKind, notify: async ({ message }) => sent.push(message) });
 * await handle.report({ ... });
 * await env.drain();
 * ```
 */
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { SafeDatabase } from "@checkstack/backend-api";
import { EMPTY_READ_SCOPE } from "@checkstack/common";
import type * as schema from "./schema";
import { createProblemsRegistry } from "./registry";
import { createProblemsService } from "./service";
import { createProblemStore } from "./store";
import { storedCorrection } from "./wording";
import {
  createOutboxStore,
  dispatchOutbox,
  emitRemoved,
  type ProblemTriggerEmitter,
} from "./outbox";
import type {
  ProblemKindExtensionPoint,
  ProblemLinkTypeExtensionPoint,
  ProblemMuteSourceExtensionPoint,
} from "@checkstack/problems-backend-api";

/** The problems tables, for `withTestDb({ schema })`. */
export * as problemsSchema from "./schema";
/** The problems migrations, for `withTestDb({ migrationsFolder })`. */
export const problemsMigrationsFolder = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

/** The three extension points one contributing plugin sees. */
export interface ProblemsTestExtensionPoints {
  kinds: ProblemKindExtensionPoint;
  linkTypes: ProblemLinkTypeExtensionPoint;
  muteSources: ProblemMuteSourceExtensionPoint;
}

export function createProblemsTestEnv({
  db,
  now,
}: {
  db: SafeDatabase<typeof schema>;
  /** The clock: move `now.value` and call `advance` to fire close timers. */
  now: { value: Date };
}) {
  /** Every automation trigger the outbox emitted, in order (`problemHooks`). */
  const triggers: Array<{ event: ProblemTriggerEvent; payload: ProblemTriggerPayload }> = [];
  const emitTrigger: ProblemTriggerEmitter = async ({ tx: _tx, ...emitted }) => {
    triggers.push(emitted);
  };
  const registry = createProblemsRegistry();
  const service = createProblemsService({ registry });
  const store = createProblemStore({ db });
  const outbox = createOutboxStore({ db });
  service.attachRuntime({
    store,
    // Reads are not what this harness is for: callers see nothing.
    auth: { resolveReadScope: async () => EMPTY_READ_SCOPE },
    now: () => now.value,
    logger: { warn: () => {}, debug: () => {} },
    userNames: async ({ ids }) => new Map(ids.map((id) => [id, id] as const)),
    scheduleTimer: async () => {},
    scheduleDispatch: async () => {},
    announceRemoved: async ({ tx, rows }) => {
      await emitRemoved({ tx, rows, registry, emitTrigger, now: now.value });
    },
  });

  /** The extension point as a plugin with id `pluginId` gets it. */
  const extensionPointsFor = ({ pluginId }: { pluginId: string }): ProblemsTestExtensionPoints => ({
    kinds: {
      register: ({ kind, ...registration }) => {
        registry.addKind({ kind, registration, pluginId });
        return service.kindHandle(kind, registration);
      },
    },
    linkTypes: {
      register: ({ linkType, ...registration }) => {
        registry.addLinkType({ linkType, registration, pluginId });
        return service.linkHandle(linkType, registration);
      },
    },
    muteSources: {
      register: (source) =>
        service.muteHandle({ muteKind: registry.addMuteSource({ source, pluginId }) }),
    },
  });

  /** Send every due outbox row (kind `notify` and link hooks), as the dispatcher job does. */
  const drain = () =>
    dispatchOutbox({
      db,
      outbox,
      registry,
      now: () => now.value,
      defaultFollowers: async () => [],
      emitTrigger,
      logger: { warn: () => {} },
    });

  /** Move the clock, close every problem whose timer is due, then drain. */
  const advance = async (ms: number) => {
    now.value = new Date(now.value.getTime() + ms);
    for (const problemId of await store.dueProblemIds({ now: now.value, limit: 500 })) {
      await store.fireTimer({ problemId, now: now.value });
    }
    await drain();
  };

  /** The minutely sweep's mute pass, then drain. */
  const sweepMutes = async () => {
    await service.reconcileMutes({ limit: 500 });
    await drain();
  };

  return { extensionPointsFor, drain, advance, sweepMutes, triggers };
}

/**
 * The pure lifecycle engine, for unit tests that simulate a kind's message
 * sequence without a database (e.g. "a flapping check sends N messages").
 */
export {
  applyReport,
  applyTimer,
  type LifecycleDecision,
  type ProblemRecord,
} from "./lifecycle";

// ─── In-memory harness (no database) ───────────────────────────────────────

import {
  clampRecoveryMs,
  defaultProblemStory,
  normalizeStory,
  plainProblemSummary,
  type ProblemEvidence,
  type ProblemKey,
  type ProblemKind,
  type ProblemMessage,
  type ProblemSummary,
  type ProblemTriggerEvent,
  type ProblemTriggerPayload,
} from "@checkstack/problems-common";
import type {
  ProblemKindHandle,
  ProblemKindRegistration,
  ProblemNotifyContext,
  ProblemSnapshot,
} from "@checkstack/problems-backend-api";
import { resolveText } from "@checkstack/common";
import {
  applyClose,
  applyReport,
  applyTimer,
  flapSummary,
  type LifecycleDecision,
  type ProblemRecord,
} from "./lifecycle";

/** One message the in-memory harness delivered to the kind's `notify`. */
export interface InMemoryProblemMessage<TKey extends ProblemKey, TEvidence extends ProblemEvidence> {
  message: ProblemMessage;
  context: ProblemNotifyContext<TKey, TEvidence>;
}

/**
 * Test harness for a domain plugin's problem kind: a real
 * {@link ProblemKindHandle} backed by the SAME pure lifecycle the Postgres
 * store runs (open, recovering, flapping, closed, close timers), with the
 * kind's own `notify` called for every due message. Use it to prove a source
 * opens and recovers its problems and words its messages, without a database.
 *
 * ```ts
 * const problems = createInMemoryProblems({ kind: satelliteOfflineProblem, notify });
 * await problems.handle.report({ ..., condition: "bad" });
 * problems.advance(5 * 60_000); // fire close timers
 * expect(problems.messages.map((m) => m.message)).toEqual(["opened", "recovered"]);
 * ```
 */
export function createInMemoryProblems<TKey extends ProblemKey, TEvidence extends ProblemEvidence>({
  kind,
  notify,
  now,
  defaultFollowerUserIds,
}: {
  kind: ProblemKind<TKey, TEvidence>;
  now?: number;
  defaultFollowerUserIds?: string[];
} & ProblemKindRegistration<TKey, TEvidence>) {
  const registration: ProblemKindRegistration<TKey, TEvidence> = notify ? { notify } : {};
  const options = { now, defaultFollowerUserIds };
  interface Row {
    record: ProblemRecord;
    key: TKey;
    dedupeKey: string;
  }
  const rows: Row[] = [];
  const messages: Array<InMemoryProblemMessage<TKey, TEvidence>> = [];
  const pending: Array<Promise<void>> = [];
  let clock = options.now ?? Date.UTC(2026, 0, 1);
  let nextId = 1;

  const activeOf = (dedupeKey: string) =>
    rows.find((row) => row.dedupeKey === dedupeKey && row.record.state !== "closed");
  const latestOf = (dedupeKey: string) => rows.findLast((row) => row.dedupeKey === dedupeKey);

  const snapshot = (row: Row): ProblemSnapshot<TKey, TEvidence> => ({
    id: row.record.id,
    kindId: kind.id,
    key: row.key,
    title: row.record.title,
    summary: row.record.summary,
    severity: row.record.severity,
    state: row.record.state,
    systemId: kind.systemId(row.key),
    environmentId: kind.environmentId(row.key),
    openedAt: row.record.openedAt,
    closedAt: row.record.closedAt,
    flapCount: row.record.flapCount,
    flapStartedAt: row.record.flapStartedAt,
    occurrence: row.record.occurrence,
    evidenceAtOpen: kind.evidence.validate(row.record.evidenceAtOpen),
    evidenceLatest: kind.evidence.validate(row.record.evidenceLatest),
    evidenceAtClose: row.record.evidenceAtClose
      ? kind.evidence.validate(row.record.evidenceAtClose)
      : null,
    story:
      (row.record.state === "closed"
        ? (row.record.storyAtClose ?? row.record.storyLatest)
        : row.record.storyLatest) ??
      defaultProblemStory({ title: row.record.title, summary: row.record.summary }),
    href: `/problems/${row.record.id}`,
  });

  const apply = ({ decision, key, dedupeKey }: { decision: LifecycleDecision; key: TKey; dedupeKey: string }) => {
    if (decision.action === "ignore") return null;
    let row: Row;
    if (decision.action === "create") {
      row = { record: { id: `problem-${nextId++}`, ...decision.record }, key, dedupeKey };
      rows.push(row);
    } else {
      row = rows.find((r) => r.record.id === decision.record.id)!;
      row.record = decision.record;
    }
    for (const outbox of decision.messages) {
      const context: ProblemNotifyContext<TKey, TEvidence> = {
        message: outbox.message,
        problem: snapshot(row),
        idempotencyKey: `problem:${row.record.id}:${outbox.seq}`,
        flapSummary:
          outbox.message === "recovered" || outbox.message === "flapping"
            ? flapSummary({ record: row.record, until: new Date(clock) })
            : null,
        defaultFollowerUserIds: options.defaultFollowerUserIds ?? [],
      };
      messages.push({ message: outbox.message, context });
      if (registration.notify) pending.push(registration.notify(context));
    }
    return row;
  };

  /** Fire every close timer due at or before the current clock. */
  const fireTimers = () => {
    for (const row of rows) {
      const closeAt = row.record.closeAt;
      if (row.record.state === "closed" || !closeAt || closeAt.getTime() > clock) continue;
      apply({
        decision: applyTimer({ current: row.record, now: new Date(clock) }),
        key: row.key,
        dedupeKey: row.dedupeKey,
      });
    }
  };

  const summaryOf = (row: Row): ProblemSummary => ({
    id: row.record.id,
    kindId: kind.id,
    kindLabel: resolveText(kind.label),
    icon: kind.icon,
    title: row.record.title,
    summary: row.record.summary,
    severity: row.record.severity,
    state: row.record.state,
    systemId: kind.systemId(row.key),
    environmentId: kind.environmentId(row.key),
    openedAt: row.record.openedAt,
    backfilled: row.record.backfilled,
    lastBadAt: row.record.lastBadAt,
    recoveringSince: row.record.recoveringSince,
    closeAt: row.record.closeAt,
    closedAt: row.record.closedAt,
    flapCount: row.record.flapCount,
    flapStartedAt: row.record.flapStartedAt,
    occurrence: row.record.occurrence,
    responderUserId: null,
    responderName: null,
    href: `/problems/${row.record.id}`,
  });

  const handle: ProblemKindHandle<TKey, TEvidence> = {
    report: async (input) => {
      fireTimers();
      const key = kind.key.validate(input.key);
      const evidence = kind.evidence.validate(input.evidence);
      const dedupeKey = kind.dedupeKey(key);
      const current = activeOf(dedupeKey);
      const latest = latestOf(dedupeKey);
      const row = apply({
        decision: applyReport({
          current: current?.record ?? null,
          latest: latest?.record ?? null,
          report: {
            ...(input.condition === "bad"
              ? { condition: "bad" as const, severity: input.severity }
              : { condition: "clear" as const }),
            title: input.title,
            summary: plainProblemSummary({ summary: input.summary }),
            evidence,
            ...(input.story ? { story: normalizeStory({ story: input.story }) } : {}),
            observedAt: input.observedAt,
            recoveryMs: clampRecoveryMs({ recoveryMs: input.recoveryMs ?? kind.recovery.defaultMs }),
            flapLookbackMs: input.flapLookbackMs ?? kind.flap.lookbackMs,
            ...(input.alreadyOngoing === undefined ? {} : { alreadyOngoing: input.alreadyOngoing }),
          },
          kind: { clear: kind.recovery.clear, notifyOnDeescalate: kind.notifyOnDeescalate },
          mutedNow: null,
        }),
        key,
        dedupeKey,
      });
      const target = row ?? current ?? null;
      await Promise.all(pending.splice(0));
      return {
        problemId: target?.record.id ?? null,
        href: target ? `/problems/${target.record.id}` : null,
        state: target?.record.state ?? null,
      };
    },
    deleteForSubject: async (match) => {
      const before = rows.length;
      const keep = rows.filter(
        (row) =>
          !Object.entries(match).every(
            ([field, value]) => (row.key as Record<string, unknown>)[field] === value,
          ),
      );
      rows.splice(0, rows.length, ...keep);
      return before - rows.length;
    },
    listActiveKeys: async () =>
      rows.filter((row) => row.record.state !== "closed").map((row) => row.key),
    closeActive: async ({ key, reason, story }) => {
      const dedupeKey = kind.dedupeKey(kind.key.validate(key));
      const current = activeOf(dedupeKey);
      if (!current) return false;
      apply({
        decision: applyClose({
          current: current.record,
          now: new Date(clock),
          reason,
          ...(story ? { story: normalizeStory({ story }) } : {}),
        }),
        key: current.key,
        dedupeKey,
      });
      await Promise.all(pending.splice(0));
      return true;
    },
    findActive: async (rawKey) => {
      const row = activeOf(kind.dedupeKey(kind.key.validate(rawKey)));
      return row ? summaryOf(row) : null;
    },
    findActiveMany: async (rawKeys) => {
      const found = new Map<string, ProblemSummary>();
      for (const rawKey of rawKeys) {
        const dedupeKey = kind.dedupeKey(kind.key.validate(rawKey));
        const row = activeOf(dedupeKey);
        if (row) found.set(dedupeKey, summaryOf(row));
      }
      return found;
    },
    findActiveEvidence: async (rawKey) => {
      const row = activeOf(kind.dedupeKey(kind.key.validate(rawKey)));
      return row ? kind.evidence.validate(row.record.evidenceLatest) : null;
    },
    correctWording: async ({ key, correct }) => {
      const only = key === undefined ? undefined : kind.dedupeKey(kind.key.validate(key));
      const wording = storedCorrection({ kind, correct });
      let corrected = 0;
      for (const row of rows) {
        if (only !== undefined && (row.dedupeKey !== only || row.record.state === "closed")) continue;
        const change = await wording({ ...row.record, key: row.key, keyVersion: kind.key.version });
        if (!change) continue;
        row.record = { ...row.record, ...change.columns };
        corrected += 1;
      }
      return corrected;
    },
    dedupeKeyOf: ({ key }) => kind.dedupeKey(kind.key.validate(key)),
  };

  return {
    handle,
    /** Every message delivered so far, in order. */
    messages,
    /** Every problem row (closed ones included), oldest first. */
    problems: () => rows.map((row) => summaryOf(row)),
    /**
     * The full snapshot of every problem row, oldest first: what a kind's
     * `notify` sees, including the stored `story` (the newest while open, the
     * one frozen at close once closed) and both evidence moments.
     */
    snapshots: () => rows.map((row) => snapshot(row)),
    /** The current test clock (ms since epoch). */
    now: () => clock,
    /** A Date at the current test clock. */
    date: () => new Date(clock),
    /** Move the clock forward and fire the close timers that became due. */
    advance: async (ms: number) => {
      clock += ms;
      fireTimers();
      await Promise.all(pending.splice(0));
    },
  };
}
