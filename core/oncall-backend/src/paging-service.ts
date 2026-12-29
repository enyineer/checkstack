import { OUTWARD_STALE_AFTER_SECONDS, isStale } from "@checkstack/backend-api";
import type { Hook } from "@checkstack/common";
import { resolveRoute } from "@checkstack/common";
import {
  ACKNOWLEDGE_PAGE_ACTION_ID,
  ESCALATION_REASON_REQUESTED,
  isBefore,
  oncallRoutes,
  pageAcknowledgedHook,
  pageDeclinedHook,
  pageEscalatedHook,
  pageExpiredHook,
  pageNotificationKey,
  pageOpenedHook,
  planFrom,
  planOpen,
  transition,
  type OnCallResult,
  type PageAckVia,
  type PagePlan,
  type PageSource,
  type PagingChain,
} from "@checkstack/oncall-common";
import { CALL_NOT_NEEDED } from "@checkstack/voice-backend-api";
import type { CallEventType, PageRow, PageStore } from "./page-store";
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
    chain: {
      repeatCount: result.repeatCount,
      levels: result.escalation.map((level) => ({
        timeoutMinutes: level.timeoutMinutes,
        callFlowId: level.callFlowId,
        userIds: level.users
          .map((u) => u.userId)
          .filter((id): id is string => id !== null),
      })),
    },
  };
}

export interface PageDelivery {
  strategyQualifiedId: string;
  strategyLabel: string;
  success: boolean;
  error?: string;
}

export interface PagingDeps {
  store: PageStore;
  /** Fresh answer for a system (never cached: it decides who is called). */
  resolveOnCall(args: { systemId: string; at: Date }): Promise<ResolvedOnCall>;
  userNames(args: { ids: string[] }): Promise<Map<string, string | null>>;
  systemName(args: { systemId: string }): Promise<string | null>;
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
    importance: "info" | "warning" | "critical";
    idempotencyKey: string;
    collapseKey: string;
    subjects: Array<{ kind: string; id: string; name: string; url?: string }>;
    action?: { label: string; url: string };
    acknowledge?: { actionId: string; params: Record<string, unknown> };
    callFlowId?: string;
    /** The responsible team: its default call flow is used when no flow is named. */
    teamId?: string;
  }): Promise<
    Array<{
      userId: string;
      notificationId: string;
      deliveries: PageDelivery[];
    }>
  >;
  /** Whether the problem is still there (it may have closed without a page noticing). */
  problemIsOpen(args: { problemId: string }): Promise<boolean>;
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
   * has no hand-off; `close` closes it. Both must never log the service key.
   */
  handoff?: {
    open(args: {
      page: PageRow;
      summary: string;
    }): Promise<{ externalAlertId: string; provider: string } | null>;
    close(args: { page: PageRow }): Promise<void>;
  };
  /**
   * Mirror the page lifecycle to the paging-sync targets (durable outbox, see
   * `PagingSyncService`). Optional: without it nothing is mirrored.
   */
  sync?: {
    record(args: {
      pageId: string;
      type: SyncEventType;
      payload: Omit<SyncEventPayload, "at"> & { at?: Date };
      exceptProviderId?: string | null;
    }): Promise<void>;
  };
  emit<T>(hook: Hook<T>, payload: T): Promise<void>;
  schedule: {
    /** Enqueue a step; `delaySeconds` 0 runs it as soon as a worker is free. */
    step(args: {
      pageId: string;
      kind: "notify" | "timeout";
      level: number;
      cycle: number;
      delaySeconds: number;
    }): Promise<void>;
  };
  logger: { warn(message: string): void; debug(message: string): void };
  now?: () => Date;
}

export type OpenPageResult =
  | { kind: "opened"; pageId: string }
  | { kind: "existing"; pageId: string }
  | { kind: "unattached" }
  | { kind: "unknown"; reason: string }
  | { kind: "no-policy" };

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
  /** The person is called again: only the last call is recorded. */
  willRetry?: boolean;
  at?: Date;
}

export type CallFinishedResult =
  | "ignored"
  | "recorded"
  | "stale"
  | "escalated"
  | "expired";

export type PageAnswer = "done" | "already" | "closed" | "not-found";

const SYSTEM_SUBJECT_KIND = "catalog.system";
/** Longer than a live request needs to notify the first level. */
const FIRST_STEP_GRACE_SECONDS = 15;
/** For a late page whose policy no longer has the level it is at. */
const LATE_PAGE_TIMEOUT_MINUTES = 5;

/**
 * The paging engine: opens pages, walks the escalation chain, and ends a page
 * on acknowledge, resolve or expiry. All state is in the page tables; timers
 * are delayed queue jobs that re-read the page, so any pod may run any step
 * and a duplicate or late step is a no-op (see `paging.ts` for the pure rules).
 */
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
    incidentId = null,
    title,
    severity = null,
    source,
    openedByUserId = null,
    requirePolicy,
  }: {
    systemId: string;
    problemId?: string | null;
    incidentId?: string | null;
    title?: string;
    severity?: string | null;
    source: PageSource;
    openedByUserId?: string | null;
    /** Automatic paging needs a policy; a person may page on a bare schedule. */
    requirePolicy: boolean;
  }): Promise<OpenPageResult> {
    const resolved = await this.deps.resolveOnCall({
      systemId,
      at: this.now(),
    });
    if (!resolved.attached) return { kind: "unattached" };
    if (requirePolicy && resolved.policyId === null)
      return { kind: "no-policy" };
    if (resolved.unknownReason) {
      return { kind: "unknown", reason: resolved.unknownReason };
    }
    const systemName = await this.deps.systemName({ systemId });
    const { page, created } = await this.deps.store.openPage({
      id: crypto.randomUUID(),
      systemId,
      problemId,
      incidentId,
      title: title ?? pageTitleFor({ systemName }),
      severity,
      source,
      policyId: resolved.policyId,
      scheduleId: resolved.scheduleId,
      openedByUserId,
    });
    if (!created) {
      // Opened before, but nobody was told: either the request that opened it is
      // notifying right now, or its pod died before the first step ran. Look
      // again once a live request is surely done; the step then does nothing.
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

    await this.deps.store.addEvents({
      pageId: page.id,
      events: [
        {
          type: "opened",
          userId: openedByUserId,
          detail:
            source === "problem"
              ? "A problem opened on the system"
              : source === "automation"
                ? "Paged by an automation"
                : "Paged manually",
        },
      ],
    });
    await this.handOff({ page });
    await this.deps.sync?.record({
      pageId: page.id,
      type: "opened",
      payload: {},
    });
    const plan = planOpen({ chain: resolved.chain });
    await this.deps.emit(pageOpenedHook, {
      pageId: page.id,
      systemId,
      problemId,
      title: page.title,
      source,
      userIds: plan.kind === "notify" ? plan.userIds : [],
    });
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

  // ===========================================================================
  // Steps (run by queue jobs)
  // ===========================================================================

  /** Send the level at `(level, cycle)` and arm its timer. Idempotent. */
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
  }): Promise<"sent" | "expired" | "noop"> {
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
    const resolved = await this.deps.resolveOnCall({
      systemId: page.systemId,
      at: this.now(),
    });
    const plan = planFrom({ chain: resolved.chain, from: { level, cycle } });
    await this.recordSkipped({ page, plan });
    if (plan.kind === "expire") {
      await this.expirePage({ page, reason, requestedBy });
      return "expired";
    }
    const isEscalation = plan.level > 0 || plan.cycle > 0;
    // This position was notified before: the step came twice, or failed after it
    // moved the page. Finish what follows, and leave its deadline where it is.
    const notifiedUntil =
      page.currentLevel === plan.level && page.cycle === plan.cycle
        ? page.nextEscalationAt
        : null;
    const names = await this.deps.userNames({ ids: plan.userIds });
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
    const url = resolveRoute(oncallRoutes.routes.pageDetail, {
      pageId: page.id,
    });
    const notified = notifiedUntil
      ? []
      : await this.deps.notifyUsers({
      userIds: plan.userIds,
      title: isEscalation ? escalatedTitle({ title: page.title }) : page.title,
      body: pageBody({ page, systemName }),
      urgency: "page",
      importance: "critical",
      idempotencyKey: pageNotificationKey({
        pageId: page.id,
        level: plan.level,
        cycle: plan.cycle,
      }),
      collapseKey: `oncall.page.${page.id}`,
      subjects: [
        {
          kind: SYSTEM_SUBJECT_KIND,
          id: page.systemId,
          name: systemName ?? "A system",
        },
      ],
      action: { label: "View on-call alert", url },
      acknowledge: {
        actionId: ACKNOWLEDGE_PAGE_ACTION_ID,
        params: { systemId: page.systemId, pageId: page.id },
      },
      ...(plan.callFlowId ? { callFlowId: plan.callFlowId } : {}),
      ...(teamId ? { teamId } : {}),
    });

    // Send first, then move the page: the platform dedupes the send per user
    // and key, so a retry after a failure here re-sends nothing, while a failed
    // send leaves the page where it was for the queue to retry.
    const now = this.now();
    const deadline =
      notifiedUntil ??
      new Date(now.getTime() + plan.timeoutMinutes * 60_000);
    const entered = await store.enterPosition({
      id: page.id,
      level: plan.level,
      cycle: plan.cycle,
      nextEscalationAt: deadline,
    });
    if (!entered) return "noop";

    const events: Parameters<PageStore["addEvents"]>[0]["events"] = [];
    if (notified.length > 0) {
      if (isEscalation) {
        events.push({
          type: "escalated",
          level: plan.level,
          cycle: plan.cycle,
          userId: reason === "requested" ? requestedBy : null,
          detail:
            reason === "requested"
              ? ESCALATION_REASON_REQUESTED
              : plan.cycle > 0 && plan.level === 0
                ? `Nobody answered; the chain starts again (pass ${plan.cycle + 1})`
                : `Nobody answered; escalated to level ${plan.level + 1}`,
        });
      }
      for (const entry of notified) {
        events.push({
          type: "notified",
          level: plan.level,
          cycle: plan.cycle,
          userId: entry.userId,
          notificationId: entry.notificationId,
        });
        for (const delivery of entry.deliveries) {
          events.push({
            type: delivery.success ? "delivered" : "delivery_failed",
            level: plan.level,
            cycle: plan.cycle,
            userId: entry.userId,
            channel: delivery.strategyLabel,
            detail: delivery.success
              ? null
              : (delivery.error ?? "Delivery failed"),
          });
        }
      }
    }
    await store.addEvents({ pageId: page.id, events });

    if (notified.length > 0 && isEscalation) {
      await this.deps.sync?.record({
        pageId: page.id,
        type: "escalated",
        payload: { level: plan.level, cycle: plan.cycle },
      });
      await this.deps.emit(pageEscalatedHook, {
        pageId: page.id,
        systemId: page.systemId,
        problemId: page.problemId,
        title: page.title,
        level: plan.level,
        cycle: plan.cycle,
        userIds: plan.userIds,
        reason,
      });
    }
    if (!isEscalation && page.problemId && plan.userIds[0]) {
      await this.assignInitialResponder({
        page,
        userId: plan.userIds[0],
        userName: names.get(plan.userIds[0]) ?? null,
      });
    }
    await this.deps.schedule.step({
      pageId: page.id,
      kind: "timeout",
      level: plan.level,
      cycle: plan.cycle,
      delaySeconds: Math.max(0, (deadline.getTime() - now.getTime()) / 1000),
    });
    return "sent";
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
    const since = page.nextEscalationAt;
    const now = this.now();
    if (
      page.status !== "open" ||
      !since ||
      !isStale({ since, staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS, now })
    ) {
      return undefined;
    }
    const { problemId, currentLevel: level, cycle } = page;
    if (problemId && (await this.deps.problemIsOpen({ problemId }))) {
      const { chain } = await this.deps.resolveOnCall({
        systemId: page.systemId,
        at: now,
      });
      const minutes =
        chain.levels[level]?.timeoutMinutes ?? LATE_PAGE_TIMEOUT_MINUTES;
      await this.deps.store.enterPosition({
        id: page.id,
        level,
        cycle,
        nextEscalationAt: new Date(now.getTime() + minutes * 60_000),
      });
      await this.deps.store.addEvents({
        pageId: page.id,
        events: [
          {
            type: "note",
            detail: `Checkstack was not running when this level ran out of time. The problem is still open, so its ${minutes} minutes start again`,
          },
        ],
      });
      await this.deps.schedule.step({
        pageId: page.id,
        kind: "timeout",
        level,
        cycle,
        delaySeconds: minutes * 60,
      });
      return "restarted";
    }
    const expired = await this.deps.store.expire({ id: page.id, at: now });
    if (expired) {
      await this.deps.store.addEvents({
        pageId: page.id,
        events: [
          {
            type: "expired",
            level,
            cycle,
            detail:
              "Checkstack was not running when the next step was due, and it is too late to alert somebody now",
            at: now,
          },
        ],
      });
      await this.deps.sync?.record({
        pageId: page.id,
        type: "expired",
        payload: { at: since },
      });
      await this.closeHandOff({ page: expired });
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
    const resolved = await this.deps.resolveOnCall({
      systemId: page.systemId,
      at: this.now(),
    });
    const result = transition({
      state: {
        status: page.status as "open",
        level: page.currentLevel,
        cycle: page.cycle,
      },
      chain: resolved.chain,
      event: { type: "timeout", level, cycle },
    });
    if (result.kind !== "escalate") return "noop";
    if (result.plan.kind === "expire") {
      await this.recordSkipped({ page, plan: result.plan });
      await this.expirePage({ page, reason, requestedBy });
      return "expired";
    }
    // Plan from the position right after the page's own: the notify step
    // skips (and records) levels that reach nobody, and a timer that fires
    // again finds the page already moved (a stale timer is a no-op).
    await this.runNotifyStep({
      pageId: page.id,
      level: page.currentLevel + 1,
      cycle: page.cycle,
      reason,
      requestedBy,
    });
    return "escalated";
  }

  /** The sweep: re-arm the timeout of open pages whose delayed job was lost. */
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
        kind: "timeout",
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
    const acked = await store.acknowledge({ id: pageId, userId, via, at });
    if (!acked) {
      // Lost a race: somebody answered or it closed between read and write.
      const current = await store.getPage({ id: pageId });
      return current?.status === "acknowledged" ? "already" : "closed";
    }
    const names = await this.deps.userNames({ ids: [userId] });
    await store.addEvents({
      pageId,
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
    });
    if (page.problemId) {
      const assigned = await this.safely("set the responder", () =>
        this.deps.setResponder({
          problemId: page.problemId as string,
          userId,
          onlyIfUnset: false,
        }),
      );
      if (assigned) {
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
      }
    }
    await this.deps.emit(pageAcknowledgedHook, {
      pageId,
      systemId: page.systemId,
      problemId: page.problemId,
      title: page.title,
      userId,
      userName: names.get(userId) ?? null,
      via,
      acknowledgedAt: at.toISOString(),
    });
    await this.deps.sync?.record({
      pageId,
      type: "acknowledged",
      payload: { userId, via, at },
      exceptProviderId: originProviderId,
    });
    await this.closeHandOff({ page: acked });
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
    const done = await store.resolve({ id: pageId, at });
    if (!done) return "closed";
    await store.addEvents({
      pageId,
      events: [
        { type: "resolved", level: page.currentLevel, cycle: page.cycle, at },
      ],
    });
    await this.deps.sync?.record({
      pageId,
      type: "resolved",
      payload: { at },
      exceptProviderId: originProviderId,
    });
    await this.closeHandOff({ page: done });
    return "done";
  }

  /** The problem closed: its active pages resolve with it. */
  async resolveForProblem({
    problemId,
  }: {
    problemId: string;
  }): Promise<number> {
    const pages = await this.deps.store.activePagesOfProblem({ problemId });
    let resolved = 0;
    for (const page of pages) {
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

  /** Home triage acknowledged the system: its open pages are acknowledged too. */
  async acknowledgeForSystem({
    systemId,
    userId,
  }: {
    systemId: string;
    userId: string;
  }): Promise<number> {
    const pages = await this.deps.store.activePagesOfSystem({ systemId });
    let acknowledged = 0;
    for (const page of pages) {
      if (page.status !== "open") continue;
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
    }: {
      type: CallEventType;
      detail?: string;
    }) =>
      store.recordCallEvent({
        pageId: page.id,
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
    if (
      page.status !== "open" ||
      (call.outcome !== "decline" && call.outcome !== "escalate")
    ) {
      return delivery ? "recorded" : "ignored";
    }

    const declined = call.outcome === "decline";
    const recorded = await record({
      type: declined ? "declined" : "escalate_requested",
    });
    if (declined) {
      if (recorded) {
        const names = await this.deps.userNames({ ids: [reached.userId] });
        await this.deps.emit(pageDeclinedHook, {
          pageId: page.id,
          systemId: page.systemId,
          problemId: page.problemId,
          title: page.title,
          userId: reached.userId,
          userName: names.get(reached.userId) ?? null,
          level: reached.level,
          cycle: reached.cycle,
        });
      }
      return "recorded";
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

  private async handOff({ page }: { page: PageRow }): Promise<void> {
    const handoff = this.deps.handoff;
    if (!handoff) return;
    await this.safelySurfaced({
      pageId: page.id,
      what: "hand the page off",
      surface: "Raising the alert in the other tool failed",
      run: async () => {
        const opened = await handoff.open({ page, summary: page.title });
        if (!opened) return;
        await this.deps.store.setExternalAlert({
          id: page.id,
          externalAlertId: opened.externalAlertId,
        });
        page.externalAlertId = opened.externalAlertId;
        await this.deps.store.addEvents({
          pageId: page.id,
          events: [
            { type: "note", detail: `Also raised in ${opened.provider}` },
          ],
        });
      },
    });
  }

  private async closeHandOff({ page }: { page: PageRow }): Promise<void> {
    const handoff = this.deps.handoff;
    if (!handoff || !page.externalAlertId) return;
    await this.safelySurfaced({
      pageId: page.id,
      what: "close the hand-off",
      surface: "Closing the alert in the external alert provider failed",
      run: async () => {
        await handoff.close({ page });
        await this.deps.store.addEvents({
          pageId: page.id,
          events: [{ type: "note", detail: "Closed in the external provider" }],
        });
      },
    });
  }

  private async recordSkipped({
    page,
    plan,
  }: {
    page: PageRow;
    plan: PagePlan;
  }): Promise<void> {
    if (plan.skipped.length === 0) return;
    await this.deps.store.addEvents({
      pageId: page.id,
      events: plan.skipped.map((skip) => ({
        type: "skipped_level" as const,
        level: skip.level,
        cycle: skip.cycle,
        detail: `Nobody is on call at level ${skip.level + 1}`,
      })),
    });
  }

  private async expirePage({
    page,
    reason = "timeout",
    requestedBy = null,
  }: {
    page: PageRow;
    reason?: EscalationReason;
    requestedBy?: string | null;
  }): Promise<void> {
    const at = this.now();
    const expired = await this.deps.store.expire({ id: page.id, at });
    if (!expired) return;
    await this.deps.store.addEvents({
      pageId: page.id,
      events: [
        {
          type: "expired",
          level: page.currentLevel,
          cycle: page.cycle,
          userId: reason === "requested" ? requestedBy : null,
          detail:
            reason === "requested"
              ? ESCALATION_REASON_REQUESTED
              : "Nobody acknowledged after the last level",
          at,
        },
      ],
    });
    await this.deps.emit(pageExpiredHook, {
      pageId: page.id,
      systemId: page.systemId,
      problemId: page.problemId,
      title: page.title,
    });
    await this.deps.sync?.record({
      pageId: page.id,
      type: "expired",
      payload: { at },
    });
    // Nobody can answer an expired page anymore: the external alert must not
    // keep paging people for a page Checkstack gave up on.
    await this.closeHandOff({ page: expired });
    await this.safely("notify the owning team", async () => {
      const teamId = await this.deps.owningTeam({ systemId: page.systemId });
      if (!teamId) return;
      const members = await this.deps.teamMembers({ teamId });
      if (members.length === 0) return;
      const systemName = await this.deps.systemName({
        systemId: page.systemId,
      });
      await this.deps.notifyUsers({
        userIds: members,
        title: "Nobody answered an on-call alert",
        body: `**${page.title}**: everybody in the escalation policy of ${systemName ?? "the system"} was alerted and nobody acknowledged it. It needs attention now.`,
        urgency: "normal",
        importance: "critical",
        idempotencyKey: `oncall.page-expired:${page.id}`,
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

  /**
   * A side effect that must never fail the page itself, whose failure is put
   * on the page timeline (`sync_failed`). The provider's error text is NOT
   * shown: it may echo the request, which carries the service key.
   */
  private async safelySurfaced({
    pageId,
    what,
    surface,
    run,
  }: {
    pageId: string;
    what: string;
    surface: string;
    run: () => Promise<void>;
  }): Promise<void> {
    const ok = await this.safely(what, run);
    if (ok) return;
    await this.deps.store
      .addEvents({ pageId, events: [{ type: "sync_failed", detail: surface }] })
      .catch(() => {});
  }

  /** A side effect that must never fail the page itself. */
  private async safely(
    what: string,
    run: () => Promise<void>,
  ): Promise<boolean> {
    try {
      await run();
      return true;
    } catch (error) {
      this.deps.logger.warn(
        `Page side effect failed (${what}): ${String(error)}`,
      );
      return false;
    }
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
