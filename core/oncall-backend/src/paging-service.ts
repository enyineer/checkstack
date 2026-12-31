import { createHash } from "node:crypto";
import { problemReference } from "@checkstack/problems-common";
import { OUTWARD_STALE_AFTER_SECONDS, isStale } from "@checkstack/backend-api";
import {
  IN_APP_DELIVERY_ID,
  NO_CHANNEL_DELIVERY_ID,
} from "@checkstack/notification-common";
import type { AcknowledgeSource } from "@checkstack/triage-common";
import type { ProblemSeverity } from "@checkstack/problems-common";
import type { Hook } from "@checkstack/common";
import { extractErrorMessage, resolveRoute } from "@checkstack/common";
import {
  ACKNOWLEDGE_PAGE_ACTION_ID,
  ESCALATION_REASON_REQUESTED,
  EXPIRY_REASON_UNREACHED,
  isBefore,
  oncallRoutes,
  pageAcknowledgedHook,
  pageDeclinedHook,
  pageEscalatedHook,
  pageExpiredHook,
  pageNotificationKey,
  pageOpenedHook,
  decideProblemAlert,
  type PolicyAlertFilter,
  type ProblemAlertCause,
  type ProblemAlertDecision,
  planCatchUp,
  planFrom,
  planOpen,
  SKIP_REASON_UNREADABLE,
  transition,
  type OnCallResult,
  type PageAckVia,
  type PagePlan,
  type PagePosition,
  type PageSource,
  type PagingChain,
  type SkippedLevel,
} from "@checkstack/oncall-common";
import { CALL_NOT_NEEDED } from "@checkstack/voice-backend-api";
import type {
  CallEventType,
  NewPageEvent,
  PageRow,
  PageStore,
  PageWriteHook,
} from "./page-store";
import type { NotifiedDelivery } from "./schema";
import { VOICE_STRATEGY_QUALIFIED_ID } from "@checkstack/voice-backend-api";
import type { HandoffTarget } from "./schema";
import type { OncallTransaction } from "./service";
import type { SyncEventPayload, SyncEventType } from "./paging-sync-store";

/** Fallback title of a page raised without a message. */
export const pageTitleFor = ({
  systemName,
}: {
  systemName: string | null;
}): string => `On-call alert for ${systemName ?? "a system"}`;

/**
 * The title of an alert that moved on to the next person. The alert's own title
 * often starts with what happened ("SLO breached: ..."), so nothing is put in
 * front of it.
 */
export const escalatedTitle = ({ title }: { title: string }): string =>
  `${title} (escalated)`;

/** What the engine needs to know about a system's on-call answer. */
export interface ResolvedOnCall {
  attached: boolean;
  policyId: string | null;
  scheduleId: string | null;
  unknownReason: string | null;
  chain: PagingChain;
  /** Which problems the policy alerts for; null without a policy. */
  alertFilter: PolicyAlertFilter | null;
  /** The Checkstack users on call on the attached schedule. */
  scheduleUserIds: string[];
}

/** The chain of a resolver answer; users that are not Checkstack users cannot be paged. */
export function chainOfResult({
  result,
}: {
  result: OnCallResult;
}): ResolvedOnCall {
  return {
    attached: result.attached,
    policyId: result.policy?.id ?? null,
    scheduleId: result.schedule?.id ?? null,
    unknownReason: result.unknownReason,
    alertFilter: result.policy
      ? {
          minSeverity: result.policy.minSeverity,
          problemKindIds: result.policy.problemKindIds,
        }
      : null,
    scheduleUserIds: result.current.flatMap(({ user }) => user.userId ?? []),
    chain: {
      repeatCount: result.repeatCount,
      levels: result.escalation.map((level) => ({
        timeoutMinutes: level.timeoutMinutes,
        callFlowId: level.callFlowId,
        userIds: level.users
          .map((u) => u.userId)
          .filter((id): id is string => id !== null),
        unreadable: Boolean(level.unknownReason),
      })),
    },
  };
}

export interface PageDelivery {
  strategyQualifiedId: string;
  strategyLabel: string;
  success: boolean;
  error?: string;
  /** The outcome is not known yet. */
  pending?: boolean;
}

/**
 * Whether a level surely reached nobody outside the app: every channel of every
 * person failed, or nobody has one. A delivery that is still on its way counts
 * as reached, and so does an answer that names nobody.
 */
export function reachedNobodyOutside({
  notified,
}: {
  notified: ReadonlyArray<{ deliveries: readonly PageDelivery[] }>;
}): boolean {
  return (
    notified.length > 0 &&
    notified.every(({ deliveries }) =>
      deliveries.every(
        ({ strategyQualifiedId, success, pending }) =>
          strategyQualifiedId === IN_APP_DELIVERY_ID || (!success && !pending),
      ),
    )
  );
}

/**
 * Whether the next step follows early, because waiting for an answer of people
 * who were not told would only cost time. The last step keeps its time: after it
 * nobody else would be alerted. A new pass comes early only when the people have
 * no channel at all: during an outage of a channel, passes that follow quickly
 * would be used up before it is over.
 */
function followsEarly({
  plan,
  chain,
  notified,
}: {
  plan: PagePlan & { kind: "notify" };
  chain: PagingChain;
  notified: ReadonlyArray<{ deliveries: readonly PageDelivery[] }>;
}): boolean {
  if (plan.timeoutMinutes <= UNREACHED_TIMEOUT_MINUTES) return false;
  if (!reachedNobodyOutside({ notified })) return false;
  const next = planFrom({
    chain,
    from: { level: plan.level + 1, cycle: plan.cycle },
  });
  if (next.kind !== "notify") return false;
  return (
    next.cycle === plan.cycle ||
    notified.every(({ deliveries }) =>
      deliveries.every(({ strategyQualifiedId }) =>
        [IN_APP_DELIVERY_ID, NO_CHANNEL_DELIVERY_ID].includes(
          strategyQualifiedId,
        ),
      ),
    )
  );
}

/**
 * The notification id a person gets for one position of a page. Known before
 * anything is sent, so an answer that arrives while other people are still being
 * reached already finds the page it belongs to.
 */
export function pageNotificationId({
  key,
  userId,
}: {
  /** See `pageNotificationKey`. */
  key: string;
  userId: string;
}): string {
  const hex = createHash("sha256").update(`${key}:${userId}`).digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}

/**
 * Whether it is certain that nobody of a step was or will be told: everybody's
 * channels failed, and at least one phone call failed for good after the
 * sending. A step whose channels all failed while sending keeps the short wait
 * of {@link followsEarly}.
 */
export function everybodyUnreachable({
  deliveries,
}: {
  deliveries: ReadonlyArray<NotifiedDelivery | null>;
}): boolean {
  return (
    deliveries.length > 0 &&
    deliveries.every(
      (delivery) =>
        delivery?.awaiting !== undefined &&
        delivery.reached === false &&
        delivery.awaiting.every(
          (id) => id === VOICE_STRATEGY_QUALIFIED_ID && delivery.callFailed,
        ),
    ) &&
    deliveries.some((delivery) => delivery?.callFailed)
  );
}

export const STARTED_EARLY_NOTE =
  "Nobody could be reached, so the next step started early";

/** One time a problem started. */
export interface ProblemOccurrence {
  /** Counts the times it started. */
  episode: number;
  since: Date;
}

/** Whether a page already is the alert for this time the problem started. */
export function coversOccurrence({
  page,
  occurrence,
}: {
  page: Pick<PageRow, "status" | "problemEpisode" | "openedAt">;
  occurrence: ProblemOccurrence;
}): boolean {
  if (page.problemEpisode !== null)
    return page.problemEpisode >= occurrence.episode;
  // Raised by a person or an automation: it counts while it is active, and
  // afterwards for the time it was raised in.
  return isActivePage(page) || page.openedAt >= occurrence.since;
}

const isActivePage = ({ status }: Pick<PageRow, "status">): boolean =>
  status === "open" || status === "acknowledged";

export interface PagingDeps {
  store: PageStore;
  /** Fresh answer for a system (never cached: it decides who is called). */
  resolveOnCall(args: { systemId: string; at: Date }): Promise<ResolvedOnCall>;
  userNames(args: { ids: string[] }): Promise<Map<string, string | null>>;
  systemName(args: { systemId: string }): Promise<string | null>;
  /** The time zone of an on-call schedule. */
  scheduleTimeZone(args: { scheduleId: string }): Promise<string | null>;
  /** The team that owns the system. */
  owningTeam(args: { systemId: string }): Promise<string | null>;
  /** The people of a team, for the "nobody answered" notice. */
  teamMembers(args: { teamId: string }): Promise<string[]>;
  /** The platform's page delivery (notification `notifyUsers`). */
  notifyUsers(args: {
    userIds: string[];
    title: string;
    body: string;
    urgency: "page" | "normal";
    /** About an on-call alert: also for channels limited to on-call alerts. */
    onCall?: boolean;
    importance: "info" | "warning" | "critical";
    idempotencyKey: string;
    /** The id each person's notification gets. */
    notificationIds?: Record<string, string>;
    collapseKey: string;
    subjects: Array<{ kind: string; id: string; name: string; url?: string }>;
    action?: { label: string; url: string };
    acknowledge?: { actionId: string; params: Record<string, unknown> };
    callFlowId?: string;
    /** The responsible team: its default call flow is used when no flow is named. */
    teamId?: string;
    /** Records the page is about, for a channel that looks things up. */
    references?: Array<{ kind: string; id: string }>;
    /** Time zone of the attached on-call schedule. */
    timeZone?: string;
  }): Promise<
    Array<{
      userId: string;
      notificationId: string;
      deliveries: PageDelivery[];
    }>
  >;
  /**
   * Whether the problem is still there (it may have closed without a page
   * noticing). With `episode`, a problem that closed and came back since is
   * not: the page was for the time before.
   */
  problemIsOpen(args: {
    problemId: string;
    episode?: number | null;
  }): Promise<boolean>;
  /** Generic responder on the problem (problems platform). */
  setResponder(args: {
    problemId: string;
    userId: string | null;
    onlyIfUnset: boolean;
  }): Promise<void>;
  /** Mirror an acknowledgement onto Home triage, as the person who answered. */
  acknowledgeOnHome(args: { userId: string; systemId: string }): Promise<void>;
  /**
   * Optional alert hand-off to an external provider (GoAlert, PagerDuty).
   * `open` returns the external alert id, or null when this page's schedule
   * has no hand-off; `close` closes it and throws when it could not. Both must
   * never log the service key.
   */
  handoff?: {
    open(args: {
      page: PageRow;
      summary: string;
      /** Called with the place before the alert is raised there. */
      onTarget: (target: HandoffTarget) => Promise<void>;
    }): Promise<{ externalAlertId: string; provider: string } | null>;
    close(args: { page: PageRow }): Promise<void>;
  };
  /**
   * Mirror the page lifecycle to the paging-sync targets (durable outbox, see
   * `PagingSyncService`). Optional: without it nothing is mirrored. Returns what
   * starts the delivery once the transaction is committed.
   */
  sync?: {
    record(
      args: SyncRecord & { pageId: string; tx: OncallTransaction },
    ): Promise<() => Promise<void>>;
  };
  /**
   * Whether the person may respond to on-call alerts of the system (the operate
   * rule, or the Responder role of a team on it). Throws when it cannot be told.
   */
  mayOperatePages(args: { userId: string; systemId: string }): Promise<boolean>;
  /** Announce it in the transaction: a failure rolls the change back. */
  emit<T>(hook: Hook<T>, payload: T, tx: OncallTransaction): Promise<void>;
  schedule: {
    /** Enqueue a step; `delaySeconds` 0 runs it as soon as a worker is free. */
    step(args: {
      pageId: string;
      kind: "notify" | "timeout";
      level: number;
      cycle: number;
      delaySeconds: number;
    }): Promise<void>;
    /** Enqueue raising or closing the page's alert in the other tool. */
    handoff?(args: {
      pageId: string;
      /** Tells the attempts apart: the state of the page and the attempt. */
      attempt: string;
      delaySeconds: number;
    }): Promise<void>;
  };
  logger: { warn(message: string): void; debug(message: string): void };
  now?: () => Date;
}

interface SyncRecord {
  type: SyncEventType;
  payload: Omit<SyncEventPayload, "at"> & { at?: Date };
  exceptProviderId?: string | null;
}

export type OpenPageResult =
  | { kind: "opened"; pageId: string }
  | { kind: "existing"; pageId: string }
  | { kind: "unattached" }
  /** The problem resolved meanwhile: nothing was opened. */
  | { kind: "closed" }
  | { kind: "unknown"; reason: string }
  | { kind: "no-policy" }
  /** The policy does not alert for this problem. */
  | {
      kind: "filtered";
      decision: Exclude<ProblemAlertDecision, "alert">;
      /** Who is on call on the attached schedule. */
      scheduleUserIds: string[];
    };

/** Why a page moves on: the level's timer ran out, or somebody asked for it in a phone call. */
export type EscalationReason = "timeout" | "requested";

/** What a finished phone call of a page notification reports. */
export interface FinishedCall {
  /** The platform notification the call belongs to. */
  notificationId: string;
  /** How the call ended: `acknowledge`, `decline`, or anything else (no answer, hung up). */
  outcome: string | null;
  /** How the call itself went: `completed`, `busy`, `failed`, ... */
  status?: string;
  /** Why nobody was reached, in a sentence. */
  detail?: string;
  /** The person picked up, however the call ended. */
  answered?: boolean;
  /** The person is called again: only the last call is recorded. */
  willRetry?: boolean;
  at?: Date;
}

export type CallFinishedResult =
  "ignored" | "recorded" | "stale" | "escalated" | "expired";

export type PageAnswer = "done" | "already" | "closed" | "not-found";

const SYSTEM_SUBJECT_KIND = "catalog.system";
/** Longer than a live request needs to notify the first level. */
const FIRST_STEP_GRACE_SECONDS = 15;
/** How often a page that waits for a schedule looks at it again. */
const HOLD_RETRY_SECONDS = 60;
/** How long a page waits for a schedule that cannot be read before it gives up. */
const HOLD_MAX_MS = 24 * 3_600_000;
/** How long one worker owns a page's alert in the other tool. */
const HANDOFF_LEASE_MS = 120_000;
/** Longest one attempt may take, well within the lease. */
const HANDOFF_TIMEOUT_MS = 60_000;
/** Attempts to raise or to close before a person has to do it. */
export const HANDOFF_MAX_ATTEMPTS = 8;
const HANDOFF_RETRY_SECONDS = 10;
/**
 * How far the clock of the server that runs an attempt may be behind the one
 * that made it due. Shorter than the first retry and than what a lease leaves
 * after {@link HANDOFF_TIMEOUT_MS}, so nothing is taken twice.
 */
const HANDOFF_CLOCK_TOLERANCE_MS = 5000;
/** How long the pages of a deleted system wait for the other tools. */
const DELETED_SYSTEM_KEEP_MS = 24 * 3_600_000;

/** An answer came before everybody at this level was reached. */
export class StepStillSendingError extends Error {
  constructor() {
    super("The on-call alert is still being sent to this step");
    this.name = "StepStillSendingError";
  }
}
/**
 * How long a level that reached nobody outside the app is waited for, when
 * somebody else can be alerted. Long enough for the first retries of a channel
 * that failed for a moment.
 */
const UNREACHED_TIMEOUT_MINUTES = 2;
/** For a late page whose policy no longer has the level it is at. */
const LATE_PAGE_TIMEOUT_MINUTES = 5;

/**
 * The paging engine: opens pages, walks the escalation chain, and ends a page
 * on acknowledge, resolve or expiry. All state is in the page tables; timers
 * are delayed queue jobs that re-read the page, so any pod may run any step
 * and a duplicate or late step is a no-op (see `paging.ts` for the pure rules).
 */
/** A due date no page is past: asks the store for every pending hand-off. */
const FOREVER = new Date("9999-01-01T00:00:00Z");

export class PagingService {
  constructor(private readonly deps: PagingDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  // ===========================================================================
  // Opening
  // ===========================================================================

  async openPage({
    systemId,
    problemId = null,
    occurrence = null,
    incidentId = null,
    title,
    severity = null,
    source,
    openedByUserId = null,
    requirePolicy,
    onlyWhen,
  }: {
    systemId: string;
    problemId?: string | null;
    /** The time the problem started this page is for; one page is raised per time. */
    occurrence?: ProblemOccurrence | null;
    incidentId?: string | null;
    title?: string;
    severity?: string | null;
    source: PageSource;
    openedByUserId?: string | null;
    /** Automatic paging needs a policy; a person may page on a bare schedule. */
    requirePolicy: boolean;
    /**
     * The problem as the policy's filter judges it. Given for automatic
     * alerts only: a person or an automation is never filtered.
     */
    onlyWhen?: {
      severity: ProblemSeverity;
      kindId: string;
      cause: ProblemAlertCause;
    };
  }): Promise<OpenPageResult> {
    const resolved = await this.deps.resolveOnCall({
      systemId,
      at: this.now(),
    });
    if (!resolved.attached) return { kind: "unattached" };
    if (requirePolicy && resolved.policyId === null)
      return { kind: "no-policy" };
    // A problem always gets its page: it waits for the schedule. A person is told
    // at once that nobody can be reached now.
    const { levels } = resolved.chain;
    if (
      source !== "problem" &&
      levels.some((level) => level.unreadable) &&
      levels.every((level) => level.userIds.length === 0)
    ) {
      return {
        kind: "unknown",
        reason: resolved.unknownReason ?? "A schedule could not be read.",
      };
    }
    if (problemId && occurrence) {
      const known = await this.deps.store.pagesOfProblems({
        problemIds: [problemId],
      });
      const covering = known.find((page) =>
        coversOccurrence({ page, occurrence }),
      );
      if (covering) return this.existingPage({ page: covering });
      // Left over from the last time: it would stand in the way of this one.
      for (const page of known) {
        if (isActivePage(page)) await this.resolve({ pageId: page.id });
      }
    }
    // After the pages there are: an alert already open stays, whatever the
    // problem's severity is now.
    if (onlyWhen && resolved.alertFilter) {
      const decision = decideProblemAlert({
        filter: resolved.alertFilter,
        problem: onlyWhen,
        cause: onlyWhen.cause,
      });
      if (decision !== "alert") {
        return {
          kind: "filtered",
          decision,
          scheduleUserIds: resolved.scheduleUserIds,
        };
      }
    }
    const systemName = await this.deps.systemName({ systemId });
    // Asked last: looking up who is on call can take long enough for the
    // problem to resolve. One that resolves after this is caught before the
    // first notification (see `runNotifyStep`).
    if (await this.isProblemOver({ problemId, episode: occurrence?.episode })) {
      return { kind: "closed" };
    }
    const plan = planOpen({ chain: resolved.chain });
    const now = this.now();
    const out = this.goingOut({
      sync: { type: "opened", payload: {} },
      emit: ({ page, tx }) =>
        this.deps.emit(
          pageOpenedHook,
          {
            pageId: page.id,
            systemId,
            problemId,
            title: page.title,
            source,
            userIds: plan.kind === "notify" ? plan.userIds : [],
          },
          tx,
        ),
    });
    const { page, created } = await this.deps.store.openPage({
      page: {
        id: crypto.randomUUID(),
        systemId,
        problemId,
        problemEpisode: occurrence?.episode ?? null,
        incidentId,
        title: title ?? pageTitleFor({ systemName }),
        severity,
        source,
        policyId: resolved.policyId,
        scheduleId: resolved.scheduleId,
        openedByUserId,
        openedAt: now,
        handoffDueAt: this.deps.handoff ? now : null,
      },
      events: [
        {
          type: "opened",
          userId: openedByUserId,
          at: now,
          detail:
            source === "problem"
              ? "A problem opened on the system"
              : source === "automation"
                ? "Paged by an automation"
                : "Paged manually",
        },
      ],
      onWritten: out.onWritten,
    });
    if (!created) return this.existingPage({ page });
    await out.send();
    await this.queueHandoff({ page });
    // Notify now for immediacy; the queue job is the retry vehicle.
    try {
      await this.runNotifyStep({ pageId: page.id, level: 0, cycle: 0 });
    } catch (error) {
      this.deps.logger.warn(
        `First notification of page ${page.id} failed, retrying through the queue: ${String(error)}`,
      );
      await this.deps.schedule.step({
        pageId: page.id,
        kind: "notify",
        level: 0,
        cycle: 0,
        delaySeconds: 0,
      });
    }
    return { kind: "opened", pageId: page.id };
  }

  /**
   * Whether the page's problem resolved. A problem that cannot be read counts
   * as open: an alert is never dropped because a read failed.
   */
  private async isProblemOver({
    problemId,
    episode,
  }: {
    problemId: string | null;
    episode: number | null | undefined;
  }): Promise<boolean> {
    if (!problemId) return false;
    try {
      return !(await this.deps.problemIsOpen({ problemId, episode }));
    } catch (error) {
      this.deps.logger.warn(
        `Could not check whether problem ${problemId} is still open: ${String(error)}`,
      );
      return false;
    }
  }

  /**
   * Opened before. When nobody was told, either the request that opened it is
   * notifying right now, or its pod died before the first step ran. Look again
   * once a live request is surely done; the step then does nothing.
   */
  private async existingPage({
    page,
  }: {
    page: PageRow;
  }): Promise<OpenPageResult> {
    if (page.status === "open" && page.nextEscalationAt === null) {
      await this.deps.schedule.step({
        pageId: page.id,
        kind: "notify",
        level: page.currentLevel,
        cycle: page.cycle,
        delaySeconds: FIRST_STEP_GRACE_SECONDS,
      });
    }
    return { kind: "existing", pageId: page.id };
  }

  // ===========================================================================
  // Steps (run by queue jobs)
  // ===========================================================================

  /**
   * Send the level at `(level, cycle)` and arm its timer. Idempotent. A level
   * whose schedule cannot be read is passed over for the next one, and the page
   * comes back to it before it gives up.
   */
  async runNotifyStep({
    pageId,
    level,
    cycle,
    reason = "timeout",
    requestedBy = null,
  }: {
    pageId: string;
    level: number;
    cycle: number;
    /** Why the page is moving on to this position (an escalation only). */
    reason?: EscalationReason;
    /** Who asked for it, when `reason` is `requested`. */
    requestedBy?: string | null;
  }): Promise<"sent" | "held" | "expired" | "noop"> {
    const { store } = this.deps;
    const page = await store.getPage({ id: pageId });
    if (!page || page.status !== "open") return "noop";
    const late = await this.settleLatePage({ page });
    if (late) return late === "expired" ? "expired" : "noop";
    // A step that is already behind the page is superseded.
    if (
      isBefore({
        a: { level, cycle },
        b: { level: page.currentLevel, cycle: page.cycle },
      })
    ) {
      return "noop";
    }
    // Alerted already: the step came twice, or failed after it moved the page.
    if (isAt({ page, position: { level, cycle } })) {
      await this.queueTimeout({ page });
      await this.startNextStepIfUnreachable({ pageId, level, cycle });
      return "sent";
    }
    const resolved = await this.deps.resolveOnCall({
      systemId: page.systemId,
      at: this.now(),
    });
    // Checked right before anybody is alerted, the first time and on every
    // escalation: the problem may have resolved before the page existed, so no
    // event ends it.
    if (
      await this.isProblemOver({
        problemId: page.problemId,
        episode: page.problemEpisode,
      })
    ) {
      await this.resolve({ pageId: page.id });
      return "noop";
    }
    const { plan, skipped } = await this.planNext({
      page,
      chain: resolved.chain,
      from: { level, cycle },
    });
    if (!plan) return this.holdPage({ page, skipped });
    if (plan.kind === "expire") {
      await this.expirePage({ page, skipped, reason, requestedBy });
      return "expired";
    }
    const entered = await this.sendLevel({
      page,
      plan,
      chain: resolved.chain,
      scheduleId: resolved.scheduleId,
      skipped,
      reason,
      requestedBy,
    });
    if (!entered) return "noop";
    await this.queueTimeout({ page: entered });
    // A call may have failed while others were still being reached.
    await this.startNextStepIfUnreachable({
      pageId,
      level: entered.currentLevel,
      cycle: entered.cycle,
    });
    return "sent";
  }

  /** Run the timeout step when the time of the page's level is over. */
  private async queueTimeout({ page }: { page: PageRow }): Promise<void> {
    const now = this.now();
    const deadline = page.nextEscalationAt ?? now;
    await this.deps.schedule.step({
      pageId: page.id,
      kind: "timeout",
      level: page.currentLevel,
      cycle: page.cycle,
      delaySeconds: Math.max(0, (deadline.getTime() - now.getTime()) / 1000),
    });
  }

  /**
   * Notify the people of a level, then move the page there. Send first: the
   * platform dedupes the send per user and key, so a retry after a failure here
   * re-sends nothing, while a failed send leaves the page where it was for the
   * queue to retry. Who is being notified is stored before anything is sent, so
   * they can answer at once. Undefined when the page was answered or moved on
   * meanwhile.
   */
  private async sendLevel({
    page,
    plan,
    chain,
    scheduleId,
    skipped,
    reason,
    requestedBy,
  }: {
    page: PageRow;
    plan: PagePlan & { kind: "notify" };
    chain: PagingChain;
    /** The schedule attached to the system, for its time zone. */
    scheduleId: string | null;
    skipped: NewPageEvent[];
    reason: EscalationReason;
    requestedBy: string | null;
  }): Promise<PageRow | undefined> {
    const { store } = this.deps;
    const target: PagePosition = { level: plan.level, cycle: plan.cycle };
    const isEscalation = plan.level > 0 || plan.cycle > 0;
    const startedAt = this.now();
    // Right after the entry that says why this level is alerted.
    const notifiedAt = new Date(startedAt.getTime() + 1);
    const names = await this.namesOf({ ids: plan.userIds });
    const systemName = await this.deps.systemName({ systemId: page.systemId });
    // Only picks the text of a phone call: not knowing it must not stop the page.
    const teamId = await this.deps
      .owningTeam({ systemId: page.systemId })
      .catch((error: unknown) => {
        this.deps.logger.warn(
          `Could not read the team responsible for a page: ${String(error)}`,
        );
        return null;
      });
    // Only words times on a phone call: not knowing it must not stop the page.
    const timeZone = scheduleId
      ? await this.deps
          .scheduleTimeZone({ scheduleId })
          .catch((error: unknown) => {
            this.deps.logger.warn(
              `Could not read the time zone of an on-call schedule: ${String(error)}`,
            );
            return null;
          })
      : null;
    const key = pageNotificationKey({ pageId: page.id, ...target });
    const notificationIds = Object.fromEntries(
      plan.userIds.map((userId) => [
        userId,
        pageNotificationId({ key, userId }),
      ]),
    );
    const notifiedEvent = ({
      userId,
      notificationId,
    }: {
      userId: string;
      notificationId: string;
    }): NewPageEvent => ({
      type: "notified",
      ...target,
      userId,
      notificationId,
      at: notifiedAt,
    });
    await store.addEvents({
      pageId: page.id,
      events: Object.entries(notificationIds).map(([userId, notificationId]) =>
        notifiedEvent({ userId, notificationId }),
      ),
    });
    const notified = await this.deps.notifyUsers({
      userIds: plan.userIds,
      title: isEscalation ? escalatedTitle({ title: page.title }) : page.title,
      body: pageBody({ page, systemName }),
      urgency: "page",
      importance: "critical",
      idempotencyKey: key,
      notificationIds,
      collapseKey: `oncall.page.${page.id}`,
      subjects: [
        {
          kind: SYSTEM_SUBJECT_KIND,
          id: page.systemId,
          name: systemName ?? "A system",
        },
      ],
      action: {
        label: "View on-call alert",
        url: resolveRoute(oncallRoutes.routes.pageDetail, { pageId: page.id }),
      },
      acknowledge: {
        actionId: ACKNOWLEDGE_PAGE_ACTION_ID,
        params: { systemId: page.systemId, pageId: page.id },
      },
      ...(plan.callFlowId ? { callFlowId: plan.callFlowId } : {}),
      ...(teamId ? { teamId } : {}),
      ...(page.problemId
        ? { references: [problemReference({ problemId: page.problemId })] }
        : {}),
      ...(timeZone ? { timeZone } : {}),
    });
    await store.addEvents({
      pageId: page.id,
      events: notified.flatMap((entry) => [
        // An instance of an earlier release chose its own id.
        ...(entry.notificationId === notificationIds[entry.userId]
          ? []
          : [notifiedEvent(entry)]),
        ...entry.deliveries
          // Accepted, but nobody knows yet whether it arrives.
          .filter((delivery) => !(delivery.success && delivery.pending))
          .map((delivery): NewPageEvent => ({
            type: delivery.success ? "delivered" : "delivery_failed",
            ...target,
            userId: entry.userId,
            channel: delivery.strategyLabel,
            detail: delivery.success
              ? null
              : (delivery.error ?? "Delivery failed"),
          })),
      ]),
    });
    for (const { userId, deliveries } of notified) {
      if (deliveries.length === 0) continue;
      const outside = deliveries.filter(
        (delivery) => delivery.strategyQualifiedId !== IN_APP_DELIVERY_ID,
      );
      await store.recordDelivery({
        pageId: page.id,
        ...target,
        userId,
        reached: outside.some(
          (delivery) => delivery.success && !delivery.pending,
        ),
        awaiting: outside
          .filter((delivery) => delivery.pending)
          .map((delivery) => delivery.strategyQualifiedId),
      });
    }
    const hurry = followsEarly({ plan, chain, notified });
    const timeoutMinutes = hurry
      ? UNREACHED_TIMEOUT_MINUTES
      : plan.timeoutMinutes;

    const out = this.goingOut(
      isEscalation
        ? {
            sync: { type: "escalated", payload: target },
            emit: ({ tx }) =>
              this.deps.emit(
                pageEscalatedHook,
                {
                  pageId: page.id,
                  systemId: page.systemId,
                  problemId: page.problemId,
                  title: page.title,
                  ...target,
                  userIds: plan.userIds,
                  reason,
                },
                tx,
              ),
          }
        : {},
    );
    const entered = await store.enterPosition({
      id: page.id,
      ...target,
      nextEscalationAt: new Date(
        this.now().getTime() + timeoutMinutes * 60_000,
      ),
      events: [
        ...skipped.map((event) => ({ ...event, at: startedAt })),
        ...(isEscalation
          ? [
              {
                type: "escalated" as const,
                ...target,
                at: startedAt,
                userId: reason === "requested" ? requestedBy : null,
                detail:
                  reason === "requested"
                    ? ESCALATION_REASON_REQUESTED
                    : plan.cycle > 0 && plan.level === 0
                      ? `Nobody answered; the chain starts again (pass ${plan.cycle + 1})`
                      : `Nobody answered; escalated to level ${plan.level + 1}`,
              },
            ]
          : []),
        ...(hurry
          ? [
              {
                type: "note" as const,
                ...target,
                detail: `Nobody at this level was reached outside the app, so the next step follows after ${timeoutMinutes} minutes instead of ${plan.timeoutMinutes}`,
              },
            ]
          : []),
      ],
      onWritten: out.onWritten,
    });
    if (!entered) {
      // The same step ran twice at once, or somebody answered meanwhile.
      const current = await store.getPage({ id: page.id });
      return current?.status === "open" &&
        isAt({ page: current, position: target })
        ? current
        : undefined;
    }
    await out.send();
    const [first] = plan.userIds;
    if (!isEscalation && page.problemId && first) {
      await this.assignInitialResponder({
        page,
        userId: first,
        userName: names.get(first) ?? null,
      });
    }
    return entered;
  }

  /**
   * The next thing to do from a position, and the timeline entries of the levels
   * that are passed over. No plan means: wait. The page is not given up while a
   * level that was never alerted has a schedule that cannot be read, because
   * somebody may well be on call there.
   */
  private async planNext({
    page,
    chain,
    from,
  }: {
    page: PageRow;
    chain: PagingChain;
    from: PagePosition;
  }): Promise<{ plan: PagePlan | undefined; skipped: NewPageEvent[] }> {
    const plan = planFrom({ chain, from });
    if (plan.kind === "notify") {
      return { plan, skipped: plan.skipped.map((skip) => skippedEvent(skip)) };
    }
    const events = await this.deps.store.listEvents({ pageId: page.id });
    const before = events.filter((event) => event.type === "skipped_level");
    const skipped = plan.skipped
      .filter(
        (skip) =>
          !before.some(
            (event) => event.level === skip.level && event.cycle === skip.cycle,
          ),
      )
      .map((skip) => skippedEvent(skip));
    const missed = new Set(
      [...before, ...skipped]
        .filter((event) => event.detail === SKIP_REASON_UNREADABLE)
        .map((event) => event.level ?? 0),
    );
    for (const event of events) {
      if (event.type === "notified" && event.level !== null)
        missed.delete(event.level);
    }
    const next = planCatchUp({
      chain,
      position: { level: page.currentLevel, cycle: page.cycle },
      missed,
    });
    if (next === "wait") {
      const waited = this.now().getTime() - page.openedAt.getTime();
      return { plan: waited < HOLD_MAX_MS ? undefined : plan, skipped };
    }
    return { plan: next ?? plan, skipped };
  }

  /** Nobody can be alerted until a schedule can be read: try again in a minute. */
  private async holdPage({
    page,
    skipped,
  }: {
    page: PageRow;
    /** Levels passed over that are not on the timeline yet; none on a later try. */
    skipped: NewPageEvent[];
  }): Promise<"held" | "noop"> {
    const now = this.now();
    const position = { level: page.currentLevel, cycle: page.cycle };
    const events: NewPageEvent[] =
      skipped.length === 0
        ? []
        : [
            ...skipped,
            {
              type: "note",
              detail:
                "Nobody else can be alerted until the schedule can be read. Checkstack tries again every minute",
            },
          ];
    if (page.nextEscalationAt) {
      const held = await this.deps.store.rearm({
        id: page.id,
        ...position,
        now,
        nextEscalationAt: new Date(now.getTime() + HOLD_RETRY_SECONDS * 1000),
        events,
      });
      if (!held) return "noop";
      await this.deps.schedule.step({
        pageId: page.id,
        kind: "timeout",
        ...position,
        delaySeconds: HOLD_RETRY_SECONDS,
      });
    } else {
      // Nobody was alerted yet: the page has no timer, and the sweep starts it
      // again every minute.
      await this.deps.store.addEvents({ pageId: page.id, events });
    }
    if (skipped.length > 0) {
      await this.tellOwningTeam({
        page,
        what: "tell the owning team that a schedule cannot be read",
        title: "An on-call alert waits for a schedule",
        body: ({ systemName }) =>
          `**${page.title}**: a schedule in the escalation policy of ${systemName} cannot be read, so Checkstack does not know who to alert next. It tries again every minute. Look at the alert yourself until then.`,
        idempotencyKey: `oncall.page-held:${page.id}`,
      });
    }
    return "held";
  }

  /** The level's time ran out: escalate, repeat or expire. Idempotent. */
  async runTimeoutStep({
    pageId,
    level,
    cycle,
  }: {
    pageId: string;
    level: number;
    cycle: number;
  }): Promise<"escalated" | "expired" | "noop"> {
    const page = await this.deps.store.getPage({ id: pageId });
    if (!page) return "noop";
    const late = await this.settleLatePage({ page });
    if (late) return late === "expired" ? "expired" : "noop";
    return this.moveOn({ page, level, cycle, reason: "timeout" });
  }

  /**
   * An open page whose timer ran out long ago: no instance was running. Going on
   * where it stopped would page people for something that may be over.
   *
   * - The problem is still open: the timer of the level starts again. That leaves
   *   time for a fresh check to close the problem, and if it does not, the page
   *   escalates as usual, because it is about now.
   * - Otherwise nobody needs an answer anymore: the page expires, quietly.
   *
   * Undefined for a page that is on time.
   */
  private async settleLatePage({
    page,
  }: {
    page: PageRow;
  }): Promise<"restarted" | "expired" | undefined> {
    // Without a timer nobody was alerted yet: it is due since it was opened.
    const since = page.nextEscalationAt ?? page.openedAt;
    const now = this.now();
    if (
      page.status !== "open" ||
      !isStale({ since, staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS, now })
    ) {
      return undefined;
    }
    const { problemId, currentLevel: level, cycle } = page;
    if (
      problemId &&
      (await this.deps.problemIsOpen({
        problemId,
        episode: page.problemEpisode,
      }))
    ) {
      // The first people were never told: do it now.
      if (!page.nextEscalationAt) return undefined;
      const { chain } = await this.deps.resolveOnCall({
        systemId: page.systemId,
        at: now,
      });
      const minutes =
        chain.levels[level]?.timeoutMinutes ?? LATE_PAGE_TIMEOUT_MINUTES;
      const restarted = await this.deps.store.rearm({
        id: page.id,
        level,
        cycle,
        now,
        nextEscalationAt: new Date(now.getTime() + minutes * 60_000),
        events: [
          {
            type: "note",
            detail: `Checkstack was not running when this level ran out of time. The problem is still open, so its ${minutes} minutes start again`,
          },
        ],
      });
      if (restarted) {
        await this.deps.schedule.step({
          pageId: page.id,
          kind: "timeout",
          level,
          cycle,
          delaySeconds: minutes * 60,
        });
      }
      return "restarted";
    }
    const out = this.goingOut({
      sync: { type: "expired", payload: { at: since } },
    });
    const expired = await this.deps.store.expire({
      id: page.id,
      at: now,
      events: [
        {
          type: "expired",
          level,
          cycle,
          detail: page.nextEscalationAt
            ? "Checkstack was not running when the next step was due, and it is too late to alert somebody now"
            : EXPIRY_REASON_UNREACHED,
          at: now,
        },
      ],
      onWritten: out.onWritten,
    });
    if (expired) {
      await out.send();
      await this.queueHandoff({ page: expired });
    }
    return "expired";
  }

  /**
   * Move the page on from `(level, cycle)`: the next level, the next pass, or
   * expiry. A stale position (the page is already elsewhere) is a no-op. Shared
   * by the level timer and by an early escalation after declines.
   */
  private async moveOn({
    page,
    level,
    cycle,
    reason,
    requestedBy = null,
  }: {
    page: PageRow;
    level: number;
    cycle: number;
    reason: EscalationReason;
    requestedBy?: string | null;
  }): Promise<"escalated" | "expired" | "noop"> {
    if (
      page.status !== "open" ||
      page.currentLevel !== level ||
      page.cycle !== cycle
    ) {
      return "noop";
    }
    // Plan from the position right after the page's own: the notify step
    // skips (and records) levels that reach nobody, and a timer that fires
    // again finds the page already moved (a stale timer is a no-op).
    const result = await this.runNotifyStep({
      pageId: page.id,
      level: level + 1,
      cycle,
      reason,
      requestedBy,
    });
    if (result === "sent") return "escalated";
    return result === "expired" ? "expired" : "noop";
  }

  /**
   * At start: arm the timer of every open page again, and every alert still to
   * raise or close in another tool, for what is left of each.
   * A restart can take the delayed job with it (the in-memory queue always
   * does), and the sweep would only notice after its grace. The job id is the
   * same, so a job that is still waiting is kept and nothing runs twice.
   */
  async rearmTimers({ limit }: { limit: number }): Promise<number> {
    const handoffs = await this.deps.store.dueHandoffs({
      before: FOREVER,
      limit,
    });
    for (const page of handoffs) {
      const left = (page.handoffDueAt?.getTime() ?? 0) - this.now().getTime();
      await this.queueHandoff({
        page,
        delaySeconds: Math.max(0, Math.ceil(left / 1000)),
      });
    }
    const armed = await this.deps.store.armedPages({ limit });
    for (const page of armed) {
      const left = page.nextEscalationAt.getTime() - this.now().getTime();
      await this.deps.schedule.step({
        pageId: page.id,
        kind: "timeout",
        level: page.currentLevel,
        cycle: page.cycle,
        delaySeconds: Math.max(0, Math.ceil(left / 1000)),
      });
    }
    return armed.length + handoffs.length;
  }

  /**
   * The sweep: re-arm the timeout of open pages whose delayed job was lost, and
   * the first step of pages nobody was alerted for yet.
   */
  async sweepOverdue({
    graceMs,
    limit,
  }: {
    graceMs: number;
    limit: number;
  }): Promise<number> {
    const due = await this.deps.store.duePages({
      now: this.now(),
      graceMs,
      limit,
    });
    for (const page of due) {
      await this.deps.schedule.step({
        pageId: page.id,
        kind: page.nextEscalationAt ? "timeout" : "notify",
        level: page.currentLevel,
        cycle: page.cycle,
        delaySeconds: 0,
      });
    }
    return due.length;
  }

  // ===========================================================================
  // Answering
  // ===========================================================================

  async acknowledge({
    pageId,
    userId,
    via,
    originProviderId = null,
  }: {
    pageId: string;
    userId: string;
    via: PageAckVia;
    /** The paging-sync provider the acknowledgement came from; it is not told about it again. */
    originProviderId?: string | null;
  }): Promise<PageAnswer> {
    const { store } = this.deps;
    const page = await store.getPage({ id: pageId });
    if (!page) return "not-found";
    const decision = transition({
      state: {
        status: page.status as "open",
        level: page.currentLevel,
        cycle: page.cycle,
      },
      chain: { levels: [], repeatCount: 0 },
      event: { type: "acknowledge" },
    });
    if (decision.kind === "noop") {
      return decision.reason === "already-acknowledged" ? "already" : "closed";
    }
    const at = this.now();
    const names = await this.namesOf({ ids: [userId] });
    const out = this.goingOut({
      sync: {
        type: "acknowledged",
        payload: { userId, via, at },
        exceptProviderId: originProviderId,
      },
      emit: ({ tx }) =>
        this.deps.emit(
          pageAcknowledgedHook,
          {
            pageId,
            systemId: page.systemId,
            problemId: page.problemId,
            title: page.title,
            userId,
            userName: names.get(userId) ?? null,
            via,
            acknowledgedAt: at.toISOString(),
          },
          tx,
        ),
    });
    const acked = await store.acknowledge({
      id: pageId,
      userId,
      via,
      at,
      events: [
        {
          type: "acknowledged",
          level: page.currentLevel,
          cycle: page.cycle,
          userId,
          detail: via,
          at,
        },
      ],
      onWritten: out.onWritten,
    });
    if (!acked) {
      // Lost a race: somebody answered or it closed between read and write.
      const current = await store.getPage({ id: pageId });
      return current?.status === "acknowledged" ? "already" : "closed";
    }
    await out.send();
    await this.queueHandoff({ page: acked });
    if (page.problemId) {
      await this.safely("set the responder", async () => {
        await this.deps.setResponder({
          problemId: page.problemId as string,
          userId,
          onlyIfUnset: false,
        });
        await store.addEvents({
          pageId,
          events: [
            {
              type: "responder_assigned",
              userId,
              detail: "Acknowledged the page",
            },
          ],
        });
      });
    }
    if (via !== "triage") {
      await this.safely("acknowledge on Home", () =>
        this.deps.acknowledgeOnHome({ userId, systemId: page.systemId }),
      );
    }
    return "done";
  }

  async resolve({
    pageId,
    originProviderId = null,
  }: {
    pageId: string;
    /** The paging-sync provider the resolution came from; it is not told about it again. */
    originProviderId?: string | null;
  }): Promise<PageAnswer> {
    const { store } = this.deps;
    const page = await store.getPage({ id: pageId });
    if (!page) return "not-found";
    const decision = transition({
      state: {
        status: page.status as "open",
        level: page.currentLevel,
        cycle: page.cycle,
      },
      chain: { levels: [], repeatCount: 0 },
      event: { type: "resolve" },
    });
    if (decision.kind === "noop") {
      return decision.reason === "already-resolved" ? "already" : "closed";
    }
    const at = this.now();
    const out = this.goingOut({
      sync: {
        type: "resolved",
        payload: { at },
        exceptProviderId: originProviderId,
      },
    });
    const done = await store.resolve({
      id: pageId,
      at,
      events: [
        { type: "resolved", level: page.currentLevel, cycle: page.cycle, at },
      ],
      onWritten: out.onWritten,
    });
    if (!done) return "closed";
    await out.send();
    await this.queueHandoff({ page: done });
    return "done";
  }

  /** The problem closed: its active pages resolve with it. */
  async resolveForProblem({
    problemId,
    episode,
  }: {
    problemId: string;
    /** The problem is back since: only pages from before this time are over. */
    episode?: number;
  }): Promise<number> {
    const pages = await this.deps.store.activePagesOfProblem({ problemId });
    let resolved = 0;
    for (const page of pages) {
      if (
        episode !== undefined &&
        (page.problemEpisode === null || page.problemEpisode >= episode)
      )
        continue;
      if ((await this.resolve({ pageId: page.id })) === "done") resolved += 1;
    }
    return resolved;
  }

  /** The incident resolved (or was deleted): its active pages resolve with it. */
  async resolveForIncident({
    incidentId,
  }: {
    incidentId: string;
  }): Promise<number> {
    const pages = await this.deps.store.activePagesOfIncident({ incidentId });
    let resolved = 0;
    for (const page of pages) {
      if ((await this.resolve({ pageId: page.id })) === "done") resolved += 1;
    }
    return resolved;
  }

  /**
   * The system was deleted: its active pages end, everywhere, and the pages go
   * once the other tools know it. Run while the attachment still exists: a page
   * from an earlier release finds the other tool through it.
   */
  async endForDeletedSystem({ systemId }: { systemId: string }): Promise<void> {
    const { store } = this.deps;
    for (const page of await store.activePagesOfSystem({ systemId })) {
      await this.resolve({ pageId: page.id });
    }
    const pages = await store.hideForDeletedSystem({
      systemId,
      at: this.now(),
    });
    for (const page of pages) {
      if (page.handoffDueAt) await this.runHandoffStep({ pageId: page.id });
    }
    await this.purgeDeletedSystems();
  }

  async purgeDeletedSystems(): Promise<number> {
    return this.deps.store.purgeDeletedSystems({
      giveUpBefore: new Date(this.now().getTime() - DELETED_SYSTEM_KEEP_MS),
    });
  }

  /**
   * Home triage acknowledged the system: its open pages are acknowledged too,
   * those that were open at that time and that the user may answer (they may
   * operate on-call alerts of the system, or were notified of this one).
   * Answering ONE alert also acknowledges on Home, but no other alert.
   */
  async acknowledgeForSystem({
    systemId,
    userId,
    acknowledgedAt,
    source,
  }: {
    systemId: string;
    userId: string;
    acknowledgedAt: Date;
    source: AcknowledgeSource;
  }): Promise<number> {
    if (source === "alert") return 0;
    const active = await this.deps.store.activePagesOfSystem({ systemId });
    const pages = active.filter(
      (page) => page.status === "open" && page.openedAt <= acknowledgedAt,
    );
    if (pages.length === 0) return 0;
    const mayOperate = await this.deps.mayOperatePages({ userId, systemId });
    const notified = mayOperate
      ? new Set<string>()
      : await this.deps.store.pageIdsNotifiedTo({
          userId,
          pageIds: pages.map((page) => page.id),
        });
    let acknowledged = 0;
    for (const page of pages) {
      if (!mayOperate && !notified.has(page.id)) continue;
      if (
        (await this.acknowledge({ pageId: page.id, userId, via: "triage" })) ===
        "done"
      ) {
        acknowledged += 1;
      }
    }
    return acknowledged;
  }

  /**
   * A phone call of a page notification ended with the answer the callee gave
   * (the outcome card the call reached):
   * - `decline` is only recorded on the timeline: the level's timer decides;
   * - `escalate` is recorded and moves the page to its next level at once (the
   *   policy's usual end applies at the last level: the chain repeats, or the
   *   page expires). People still being reached at the current level may still
   *   acknowledge: the page stays open and acknowledging works for anyone paged;
   * - anything else (acknowledge is handled by the acknowledge handle, no
   *   answer and hang up change nothing) is ignored.
   *
   * Cluster safe: any pod may handle it. The record is unique per notification
   * (a redelivery adds nothing) and the move is claimed with one conditional
   * UPDATE on the position the page was at, so simultaneous presses escalate
   * the page exactly once; an answer for a page somebody already acknowledged,
   * or that closed, does nothing.
   */
  async handleCallFinished({
    call,
  }: {
    call: FinishedCall;
  }): Promise<CallFinishedResult> {
    // A call that was not needed says nothing: the timeline already shows who
    // took care of the page.
    if (call.willRetry || call.status === CALL_NOT_NEEDED) return "ignored";
    const { store } = this.deps;
    const reached = await store.findNotified({
      notificationId: call.notificationId,
    });
    if (!reached) return "ignored";
    const page = await store.getPage({ id: reached.pageId });
    if (!page) return "ignored";

    const record = ({
      type,
      detail,
      onWritten,
    }: {
      type: CallEventType;
      detail?: string;
      onWritten?: PageWriteHook;
    }) =>
      store.recordCallEvent({
        page,
        onWritten,
        event: {
          type,
          level: reached.level,
          cycle: reached.cycle,
          userId: reached.userId,
          channel: "Phone call",
          detail,
          notificationId: call.notificationId,
          at: call.at ?? this.now(),
        },
      });
    // Whether the call got through is part of the page's story, also when it
    // was closed meanwhile.
    const delivery =
      call.status === undefined
        ? false
        : await (call.status === "completed"
            ? record({ type: "delivered" })
            : record({
                type: "delivery_failed",
                detail: call.detail ?? "Nobody was reached",
              }));
    if (call.status === "failed" && !call.answered) {
      await store.recordCallFailure({ notificationId: call.notificationId });
      const moved = await this.startNextStepIfUnreachable({
        pageId: page.id,
        level: reached.level,
        cycle: reached.cycle,
      });
      if (moved) return "escalated";
    }
    if (
      page.status !== "open" ||
      (call.outcome !== "decline" && call.outcome !== "escalate")
    ) {
      return delivery ? "recorded" : "ignored";
    }

    const declined = call.outcome === "decline";
    const names = declined
      ? await this.namesOf({ ids: [reached.userId] })
      : new Map<string, string | null>();
    await record({
      type: declined ? "declined" : "escalate_requested",
      onWritten: async ({ tx }) => {
        if (!declined) return;
        await this.deps.emit(
          pageDeclinedHook,
          {
            pageId: page.id,
            systemId: page.systemId,
            problemId: page.problemId,
            title: page.title,
            userId: reached.userId,
            userName: names.get(reached.userId) ?? null,
            level: reached.level,
            cycle: reached.cycle,
          },
          tx,
        );
      },
    });
    if (declined) return "recorded";
    // Others at this level are still being reached: the page is not there yet.
    // The caller tries again.
    if (
      isBefore({
        a: { level: page.currentLevel, cycle: page.cycle },
        b: reached,
      }) ||
      page.nextEscalationAt === null
    ) {
      throw new StepStillSendingError();
    }
    // A press of an earlier level cannot move a page that is already further on.
    if (page.currentLevel !== reached.level || page.cycle !== reached.cycle) {
      return "stale";
    }
    const claimed = await store.claimEarlyEscalation({
      id: page.id,
      level: reached.level,
      cycle: reached.cycle,
      now: this.now(),
    });
    if (!claimed) return "stale";
    const moved = await this.moveOn({
      page: claimed,
      level: reached.level,
      cycle: reached.cycle,
      reason: "requested",
      requestedBy: reached.userId,
    });
    return moved === "escalated"
      ? "escalated"
      : moved === "expired"
        ? "expired"
        : "stale";
  }

  // ===========================================================================
  // Internals
  // ===========================================================================

  /**
   * Do not wait out a step of which nobody can be reached. Only to a later step
   * of the same pass: the last step keeps its time, and passes are not used up
   * during an outage. Claimed like any early move, so it happens once.
   */
  private async startNextStepIfUnreachable({
    pageId,
    level,
    cycle,
  }: {
    pageId: string;
    level: number;
    cycle: number;
  }): Promise<boolean> {
    const { store } = this.deps;
    const page = await store.getPage({ id: pageId });
    if (page?.status !== "open" || !isAt({ page, position: { level, cycle } }))
      return false;
    const deliveries = await store.deliveriesAt({ pageId, level, cycle });
    if (!everybodyUnreachable({ deliveries })) return false;
    const { chain } = await this.deps.resolveOnCall({
      systemId: page.systemId,
      at: this.now(),
    });
    const next = planFrom({ chain, from: { level: level + 1, cycle } });
    if (next.kind !== "notify" || next.cycle !== cycle) return false;
    const claimed = await store.claimEarlyEscalation({
      id: pageId,
      level,
      cycle,
      now: this.now(),
    });
    if (!claimed) return false;
    await store.addEvents({
      pageId,
      events: [
        {
          type: "note",
          level,
          cycle,
          detail: STARTED_EARLY_NOTE,
          at: this.now(),
        },
      ],
    });
    const moved = await this.moveOn({
      page: claimed,
      level,
      cycle,
      reason: "timeout",
    });
    return moved === "escalated";
  }

  /**
   * What leaves the engine with a change of a page: stored in the transaction of
   * the change (`onWritten`), delivered once it is committed (`send`).
   */
  private goingOut({
    sync,
    emit,
  }: {
    sync?: SyncRecord;
    emit?: PageWriteHook;
  }): { onWritten: PageWriteHook; send: () => Promise<void> } {
    let send: (() => Promise<void>) | undefined;
    return {
      onWritten: async ({ tx, page }) => {
        if (sync)
          send = await this.deps.sync?.record({ ...sync, pageId: page.id, tx });
        await emit?.({ tx, page });
      },
      send: async () => {
        await send?.();
      },
    };
  }

  /** Names only label things: a failed lookup never holds an alert up. */
  private async namesOf({
    ids,
  }: {
    ids: string[];
  }): Promise<Map<string, string | null>> {
    try {
      return await this.deps.userNames({ ids });
    } catch (error) {
      this.deps.logger.warn(
        `Could not read the names of people on call: ${extractErrorMessage(error)}`,
      );
      return new Map();
    }
  }

  // ===========================================================================
  // The alert in another tool
  // ===========================================================================

  /** Start raising or closing the alert in the other tool, when that is due. */
  private async queueHandoff({
    page,
    delaySeconds = 0,
  }: {
    page: PageRow;
    delaySeconds?: number;
  }): Promise<void> {
    if (!page.handoffDueAt) return;
    // The row says it is due: when this fails, the sweep enqueues it.
    await this.safely("queue the alert in the other tool", async () => {
      await this.deps.schedule.handoff?.({
        pageId: page.id,
        attempt: `${page.status}-${page.handoffAttempts}`,
        delaySeconds,
      });
    });
  }

  /** The sweep: raise or close alerts in the other tool whose job was lost. */
  async sweepHandoffs({
    graceMs,
    limit,
  }: {
    graceMs: number;
    limit: number;
  }): Promise<number> {
    const due = await this.deps.store.dueHandoffs({
      before: new Date(this.now().getTime() - graceMs),
      limit,
    });
    for (const page of due) await this.queueHandoff({ page });
    return due.length;
  }

  /**
   * Raise the page's alert in the other tool, or close it when the page was
   * answered or is over. One attempt; a failed one is due again after a while,
   * and after {@link HANDOFF_MAX_ATTEMPTS} the timeline asks a person to do it.
   * The other tool's error text is NOT shown: it may echo the request, which
   * carries the service key.
   */
  async runHandoffStep({ pageId }: { pageId: string }): Promise<void> {
    const { handoff, store } = this.deps;
    if (!handoff) return;
    const now = this.now();
    const leaseUntil = new Date(now.getTime() + HANDOFF_LEASE_MS);
    const page = await store.claimHandoff({
      id: pageId,
      dueBy: new Date(now.getTime() + HANDOFF_CLOCK_TOLERANCE_MS),
      leaseUntil,
    });
    if (!page) return;
    const raising = page.status === "open";
    try {
      await withinTime({
        ms: HANDOFF_TIMEOUT_MS,
        run: () =>
          raising
            ? this.raiseHandoff({ page, handoff })
            : this.closeHandoff({ page, handoff, leaseUntil }),
      });
    } catch (error) {
      this.deps.logger.warn(
        `${raising ? "Raising" : "Closing"} the alert of page ${page.id} in the other tool failed (attempt ${page.handoffAttempts}): ${error instanceof HandoffTimeoutError ? error.message : "see the timeline of the alert"}`,
      );
      await this.retryHandoff({ page, raising, leaseUntil });
    }
  }

  private async raiseHandoff({
    page,
    handoff,
  }: {
    page: PageRow;
    handoff: NonNullable<PagingDeps["handoff"]>;
  }): Promise<void> {
    const { store } = this.deps;
    const now = this.now();
    const tooLate = isStale({
      since: page.openedAt,
      staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
      now,
    });
    const opened =
      page.externalAlertId || tooLate
        ? null
        : await handoff.open({
            page,
            summary: page.title,
            onTarget: (target) =>
              store.setHandoffTarget({ id: page.id, target }),
          });
    const raised = await store.finishRaise({
      id: page.id,
      externalAlertId: opened?.externalAlertId ?? page.externalAlertId,
      now: this.now(),
      events: opened
        ? [{ type: "note", detail: `Also raised in ${opened.provider}` }]
        : [],
    });
    // Answered while it was being raised: close it again.
    if (raised) await this.queueHandoff({ page: raised });
  }

  private async closeHandoff({
    page,
    handoff,
    leaseUntil,
  }: {
    page: PageRow;
    handoff: NonNullable<PagingDeps["handoff"]>;
    leaseUntil: Date;
  }): Promise<void> {
    const { store } = this.deps;
    // Never raised, and no attempt was made: nothing is there to close.
    if (!page.externalAlertId && !page.handoffTarget) {
      await store.finishHandoff({ id: page.id, leaseUntil });
      return;
    }
    await handoff.close({ page });
    await store.finishHandoff({
      id: page.id,
      leaseUntil,
      closedAt: this.now(),
      events: page.externalAlertId
        ? [{ type: "note", detail: "Closed in the external provider" }]
        : [],
    });
  }

  private async retryHandoff({
    page,
    raising,
    leaseUntil,
  }: {
    page: PageRow;
    raising: boolean;
    leaseUntil: Date;
  }): Promise<void> {
    const givingUp = page.handoffAttempts >= HANDOFF_MAX_ATTEMPTS;
    const delaySeconds =
      HANDOFF_RETRY_SECONDS * 2 ** (page.handoffAttempts - 1);
    const events: NewPageEvent[] = [];
    if (givingUp) {
      events.push({
        type: "sync_failed",
        detail: raising
          ? "Giving up on raising the alert in the other tool"
          : "The alert could not be closed in the external alert provider. Close it there yourself",
      });
    } else if (page.handoffAttempts === 1) {
      events.push({
        type: "sync_failed",
        detail: raising
          ? "Raising the alert in the other tool failed"
          : "Closing the alert in the external alert provider failed",
      });
    }
    const waiting = await this.deps.store.finishHandoff({
      id: page.id,
      leaseUntil,
      dueAt: givingUp
        ? null
        : new Date(this.now().getTime() + delaySeconds * 1000),
      events,
    });
    if (waiting) await this.queueHandoff({ page: waiting, delaySeconds });
  }

  private async expirePage({
    page,
    skipped,
    reason = "timeout",
    requestedBy = null,
  }: {
    page: PageRow;
    skipped: NewPageEvent[];
    reason?: EscalationReason;
    requestedBy?: string | null;
  }): Promise<void> {
    const at = this.now();
    const out = this.goingOut({
      sync: { type: "expired", payload: { at } },
      emit: ({ tx }) =>
        this.deps.emit(
          pageExpiredHook,
          {
            pageId: page.id,
            systemId: page.systemId,
            problemId: page.problemId,
            title: page.title,
          },
          tx,
        ),
    });
    const events = await this.deps.store.listEvents({ pageId: page.id });
    const anybodyAlerted = events.some((event) => event.type === "notified");
    const expired = await this.deps.store.expire({
      id: page.id,
      at,
      events: [
        ...skipped.map((event) => ({ ...event, at })),
        {
          type: "expired",
          level: page.currentLevel,
          cycle: page.cycle,
          userId: reason === "requested" ? requestedBy : null,
          detail:
            reason === "requested"
              ? ESCALATION_REASON_REQUESTED
              : anybodyAlerted
                ? "Nobody acknowledged after the last level"
                : EXPIRY_REASON_UNREACHED,
          at: new Date(at.getTime() + (skipped.length > 0 ? 1 : 0)),
        },
      ],
      onWritten: out.onWritten,
    });
    if (!expired) return;
    await out.send();
    // Nobody can answer an expired page anymore: the external alert must not
    // keep paging people for a page Checkstack gave up on.
    await this.queueHandoff({ page: expired });
    await this.tellOwningTeam({
      page,
      what: "notify the owning team",
      title: "Nobody answered an on-call alert",
      body: ({ systemName }) =>
        anybodyAlerted
          ? `**${page.title}**: nobody acknowledged it, and the escalation policy of ${systemName} has nobody left to alert. It needs attention now.`
          : `**${page.title}**: nobody could be alerted. No step of the escalation policy of ${systemName} reached anybody. It needs attention now.`,
      idempotencyKey: `oncall.page-expired:${page.id}`,
    });
  }

  /** A message to the team that owns the page's system. Never fails the page. */
  private async tellOwningTeam({
    page,
    what,
    title,
    body,
    idempotencyKey,
  }: {
    page: PageRow;
    what: string;
    title: string;
    body: (args: { systemName: string }) => string;
    idempotencyKey: string;
  }): Promise<void> {
    await this.safely(what, async () => {
      const teamId = await this.deps.owningTeam({ systemId: page.systemId });
      if (!teamId) return;
      const members = await this.deps.teamMembers({ teamId });
      if (members.length === 0) return;
      const systemName = await this.deps.systemName({
        systemId: page.systemId,
      });
      await this.deps.notifyUsers({
        userIds: members,
        title,
        body: body({ systemName: systemName ?? "the system" }),
        urgency: "normal",
        // Also on a channel that only takes on-call alerts (a phone).
        onCall: true,
        importance: "critical",
        idempotencyKey,
        collapseKey: `oncall.page.${page.id}`,
        subjects: [
          {
            kind: SYSTEM_SUBJECT_KIND,
            id: page.systemId,
            name: systemName ?? "A system",
          },
        ],
        action: {
          label: "View on-call alert",
          url: resolveRoute(oncallRoutes.routes.pageDetail, {
            pageId: page.id,
          }),
        },
      });
    });
  }

  private async assignInitialResponder({
    page,
    userId,
    userName,
  }: {
    page: PageRow;
    userId: string;
    userName: string | null;
  }): Promise<void> {
    await this.safely("assign the responder", async () => {
      await this.deps.setResponder({
        problemId: page.problemId as string,
        userId,
        onlyIfUnset: true,
      });
      await this.deps.store.addEvents({
        pageId: page.id,
        events: [
          {
            type: "responder_assigned",
            userId,
            detail: `${userName ?? "The on-call person"} is the first on call`,
          },
        ],
      });
    });
  }

  /** A side effect that must never fail the page itself. */
  private async safely(what: string, run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (error) {
      this.deps.logger.warn(
        `Page side effect failed (${what}): ${String(error)}`,
      );
    }
  }
}

/** Whether the page alerted the people at this position already. */
function isAt({
  page,
  position,
}: {
  page: PageRow;
  position: PagePosition;
}): boolean {
  return (
    page.currentLevel === position.level &&
    page.cycle === position.cycle &&
    page.nextEscalationAt !== null
  );
}

function skippedEvent({ level, cycle, reason }: SkippedLevel): NewPageEvent {
  return {
    type: "skipped_level",
    level,
    cycle,
    detail:
      reason === SKIP_REASON_UNREADABLE
        ? SKIP_REASON_UNREADABLE
        : `Nobody is on call at level ${level + 1}`,
  };
}

class HandoffTimeoutError extends Error {
  constructor({ ms }: { ms: number }) {
    super(`no answer within ${ms / 1000} seconds`);
    this.name = "HandoffTimeoutError";
  }
}

/** Give up on something slow; it may still finish, which does no harm. */
async function withinTime<T>({
  ms,
  run,
}: {
  ms: number;
  run: () => Promise<T>;
}): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new HandoffTimeoutError({ ms })), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function pageBody({
  systemName,
}: {
  page?: PageRow;
  systemName: string | null;
}): string {
  const lines = [
    `System: ${systemName ?? "unknown system"}.`,
    "Acknowledge the alert to stop the escalation.",
  ];
  return lines.join("\n\n");
}

export type { PageEventRow } from "./page-store";
