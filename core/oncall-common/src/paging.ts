/**
 * The paging state machine: pure, no I/O and no clock. A page walks an
 * escalation chain level by level, repeats it, and ends acknowledged, resolved
 * or expired. The backend gathers the chain (fresh on every step, so an edited
 * policy or a removed user takes effect at the next step) and applies the
 * effects this module returns; every race (a late timeout, a double
 * acknowledge, a resolve during a notify) is a `noop` here.
 *
 * Positions are `(level, cycle)`: `level` indexes the chain's levels in order,
 * `cycle` counts completed passes over the chain (0 = first pass). A position
 * is ordered by cycle, then level.
 */

export const PAGE_STATUSES = [
  "open",
  "acknowledged",
  "resolved",
  "expired",
] as const;
export type PageStatus = (typeof PAGE_STATUSES)[number];

/** What the chain offers one level, as the state machine needs it. */
export interface PagingLevel {
  timeoutMinutes: number;
  /** Checkstack user ids this level reaches right now (may be empty). */
  userIds: readonly string[];
  callFlowId: string | null;
  /**
   * A schedule of this level could not be read, so who is on call is not known.
   * With no `userIds` that is NOT "nobody is on call".
   */
  unreadable?: boolean;
}

export interface PagingChain {
  levels: readonly PagingLevel[];
  /** How many extra passes over the chain when nobody acknowledges. */
  repeatCount: number;
}

export interface PagePosition {
  level: number;
  cycle: number;
}

export interface PageState extends PagePosition {
  status: PageStatus;
}

/** Event detail of a skipped level whose schedule could not be read. */
export const SKIP_REASON_UNREADABLE = "schedule-unreadable";

/** A level the plan stepped over because it reaches nobody right now. */
export interface SkippedLevel extends PagePosition {
  reason: "nobody-on-call" | typeof SKIP_REASON_UNREADABLE;
}

export type PagePlan =
  | {
      kind: "notify";
      level: number;
      cycle: number;
      userIds: string[];
      callFlowId: string | null;
      timeoutMinutes: number;
      skipped: SkippedLevel[];
    }
  | {
      kind: "expire";
      /** Why the chain ended: ran out of levels and passes, or reaches nobody. */
      reason: "exhausted" | "nobody-on-call";
      skipped: SkippedLevel[];
    };

/** True when position `a` comes strictly before `b`. */
export function isBefore({
  a,
  b,
}: {
  a: PagePosition;
  b: PagePosition;
}): boolean {
  return a.cycle < b.cycle || (a.cycle === b.cycle && a.level < b.level);
}

/**
 * Plan the notification starting at `from`: the first level at or after it that
 * reaches somebody. Levels reaching nobody are skipped without waiting (their
 * timeout would only delay the next level). When the chain is exhausted and
 * more passes remain it continues at level 0 of the next pass; with no pass
 * left, or when a whole pass reaches nobody, the page expires.
 */
export function planFrom({
  chain,
  from,
}: {
  chain: PagingChain;
  from: PagePosition;
}): PagePlan {
  const skipped: SkippedLevel[] = [];
  const lastCycle = Math.max(0, chain.repeatCount);
  const isOpening = from.level === 0 && from.cycle === 0;
  let { level, cycle } = from;
  // Bounded: every iteration moves forward and cycles stop at `lastCycle`.
  for (;;) {
    if (level >= chain.levels.length) {
      if (cycle >= lastCycle || chain.levels.length === 0) {
        return {
          kind: "expire",
          reason:
            isOpening && skipped.length > 0 ? "nobody-on-call" : "exhausted",
          skipped,
        };
      }
      cycle += 1;
      level = 0;
      continue;
    }
    const current = chain.levels[level]!;
    const userIds = [...new Set(current.userIds)];
    if (userIds.length > 0) {
      return {
        kind: "notify",
        level,
        cycle,
        userIds,
        callFlowId: current.callFlowId,
        timeoutMinutes: current.timeoutMinutes,
        skipped,
      };
    }
    skipped.push({
      level,
      cycle,
      reason: current.unreadable ? SKIP_REASON_UNREADABLE : "nobody-on-call",
    });
    level += 1;
  }
}

/**
 * What to do when the chain is used up while some levels were never alerted,
 * because their schedule could not be read when it was their turn: alert the
 * first of them that can be read now, as an extra pass after the last one, or
 * wait when none can be read yet. `undefined` when no such level is left.
 */
export function planCatchUp({
  chain,
  position,
  missed,
}: {
  chain: PagingChain;
  /** Where the page is. */
  position: PagePosition;
  /** Levels that were skipped as unreadable and never alerted. */
  missed: ReadonlySet<number>;
}): (PagePlan & { kind: "notify" }) | "wait" | undefined {
  let waiting = false;
  for (const [level, current] of chain.levels.entries()) {
    if (!missed.has(level)) continue;
    if (current.userIds.length > 0) {
      const lastCycle = Math.max(0, chain.repeatCount);
      const inExtraPass = position.cycle > lastCycle && level > position.level;
      return {
        kind: "notify",
        level,
        cycle: inExtraPass
          ? position.cycle
          : Math.max(position.cycle, lastCycle) + 1,
        userIds: [...new Set(current.userIds)],
        callFlowId: current.callFlowId,
        timeoutMinutes: current.timeoutMinutes,
        skipped: [],
      };
    }
    waiting ||= current.unreadable === true;
  }
  return waiting ? "wait" : undefined;
}

/** The first notification of a new page. */
export function planOpen({ chain }: { chain: PagingChain }): PagePlan {
  return planFrom({ chain, from: { level: 0, cycle: 0 } });
}

export type PageEvent =
  | {
      type: "timeout";
      /** The position whose timer fired. */
      level: number;
      cycle: number;
    }
  | { type: "acknowledge" }
  | { type: "resolve" };

export type PageTransition =
  | {
      kind: "escalate";
      state: PageState;
      /** What to do next: notify the next level, or expire. */
      plan: PagePlan;
    }
  | { kind: "acknowledged"; state: PageState }
  | { kind: "resolved"; state: PageState }
  | {
      kind: "noop";
      state: PageState;
      reason:
        | "stale-timer"
        | "not-open"
        | "already-acknowledged"
        | "already-resolved"
        | "closed";
    };

/**
 * Apply one event to a page. Never throws; an event that no longer applies
 * (a timer of a past level, an acknowledge of a closed page) is a `noop`.
 */
export function transition({
  state,
  chain,
  event,
}: {
  state: PageState;
  chain: PagingChain;
  event: PageEvent;
}): PageTransition {
  switch (event.type) {
    case "acknowledge": {
      if (state.status === "open") {
        return {
          kind: "acknowledged",
          state: { ...state, status: "acknowledged" },
        };
      }
      return {
        kind: "noop",
        state,
        reason:
          state.status === "acknowledged" ? "already-acknowledged" : "closed",
      };
    }
    case "resolve": {
      if (state.status === "open" || state.status === "acknowledged") {
        return { kind: "resolved", state: { ...state, status: "resolved" } };
      }
      return {
        kind: "noop",
        state,
        reason: state.status === "resolved" ? "already-resolved" : "closed",
      };
    }
    case "timeout": {
      if (state.status !== "open") {
        return { kind: "noop", state, reason: "not-open" };
      }
      // Only the timer of the position the page is at counts.
      if (event.level !== state.level || event.cycle !== state.cycle) {
        return { kind: "noop", state, reason: "stale-timer" };
      }
      const plan = planFrom({
        chain,
        from: { level: state.level + 1, cycle: state.cycle },
      });
      if (plan.kind === "expire") {
        return {
          kind: "escalate",
          state: { ...state, status: "expired" },
          plan,
        };
      }
      return {
        kind: "escalate",
        state: { status: "open", level: plan.level, cycle: plan.cycle },
        plan,
      };
    }
  }
}

/** Idempotency key of the notification of one position of one page. */
export function pageNotificationKey({
  pageId,
  level,
  cycle,
}: {
  pageId: string;
  level: number;
  cycle: number;
}): string {
  return `oncall.page:${pageId}:${cycle}:${level}`;
}

// ---------------------------------------------------------------------------
// Answers given in a phone call
// ---------------------------------------------------------------------------

/**
 * Event detail that marks an escalation or expiry the callee asked for in a
 * phone call (the Escalate card of a call flow), not one the level's timer
 * caused.
 */
export const ESCALATION_REASON_REQUESTED = "requested";

/** Event detail of an alert that ended without having reached anybody. */
export const EXPIRY_REASON_UNREACHED = "nobody-reached";
