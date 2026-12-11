import {
  clampRecoveryMs,
  type ProblemEvidence,
  type ProblemKey,
  type ProblemKind,
  type ProblemMessage,
  type ProblemSummary,
} from "@checkstack/problems-common";
import type {
  ProblemKindHandle,
  ProblemKindRegistration,
  ProblemNotifyContext,
  ProblemSnapshot,
} from "./extension-point";
import {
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
 * const problems = createInMemoryProblems(satelliteOfflineProblem, registration);
 * await problems.handle.report({ ..., condition: "bad" });
 * problems.advance(5 * 60_000); // fire close timers
 * expect(problems.messages.map((m) => m.message)).toEqual(["opened", "recovered"]);
 * ```
 */
export function createInMemoryProblems<TKey extends ProblemKey, TEvidence extends ProblemEvidence>(
  kind: ProblemKind<TKey, TEvidence>,
  registration: ProblemKindRegistration<TKey, TEvidence> = {},
  options: { now?: number; defaultFollowerUserIds?: string[] } = {},
) {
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
    kindId: kind.kindId,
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
    evidenceAtOpen: kind.evidence.parse(row.record.evidenceAtOpen),
    evidenceLatest: kind.evidence.parse(row.record.evidenceLatest),
    evidenceAtClose: row.record.evidenceAtClose
      ? kind.evidence.parse(row.record.evidenceAtClose)
      : null,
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
    kindId: kind.kindId,
    kindLabel: kind.label,
    icon: kind.icon,
    title: row.record.title,
    summary: row.record.summary,
    severity: row.record.severity,
    state: row.record.state,
    systemId: kind.systemId(row.key),
    environmentId: kind.environmentId(row.key),
    openedAt: row.record.openedAt,
    lastBadAt: row.record.lastBadAt,
    recoveringSince: row.record.recoveringSince,
    closeAt: row.record.closeAt,
    closedAt: row.record.closedAt,
    flapCount: row.record.flapCount,
    flapStartedAt: row.record.flapStartedAt,
    occurrence: row.record.occurrence,
    href: `/problems/${row.record.id}`,
  });

  const handle: ProblemKindHandle<TKey, TEvidence> = {
    report: async (input) => {
      fireTimers();
      const key = kind.key.parse(input.key);
      const evidence = kind.evidence.parse(input.evidence);
      const dedupeKey = kind.dedupeKey(key);
      const current = activeOf(dedupeKey);
      const latest = latestOf(dedupeKey);
      const row = apply({
        decision: applyReport({
          current: current?.record ?? null,
          latest: latest?.record ?? null,
          report: {
            condition: input.condition,
            severity: input.severity,
            title: input.title,
            summary: input.summary ?? null,
            evidence,
            observedAt: input.observedAt,
            recoveryMs: clampRecoveryMs({ recoveryMs: input.recoveryMs ?? kind.recovery.defaultMs }),
            flapLookbackMs: input.flapLookbackMs ?? kind.flap.lookbackMs,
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
    findActive: async (rawKey) => {
      const row = activeOf(kind.dedupeKey(kind.key.parse(rawKey)));
      return row ? summaryOf(row) : null;
    },
  };

  return {
    handle,
    /** Every message delivered so far, in order. */
    messages,
    /** Every problem row (closed ones included), oldest first. */
    problems: () => rows.map((row) => summaryOf(row)),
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
