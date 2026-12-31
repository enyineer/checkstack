import type { SloService } from "./service";
import type {
  SloObjective,
  SloStatus,
  SloDowntimeEvent,
  DowntimeSource,
} from "@checkstack/slo-common";
import type { AdvisoryLockService } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type { SystemHealthStatus } from "@checkstack/healthcheck-common";
import type { SignalService } from "@checkstack/signal-common";
import { SLO_STATUS_CHANGED } from "@checkstack/slo-common";

/**
 * Runs a write that changes one objective's error budget. `write` performs
 * the durable downtime write; the writer wraps it (e.g. in the `slo` entity's
 * `handle.mutate`) and must call it exactly once.
 */
export type SloBudgetWriter = (args: {
  objectiveId: string;
  write: () => Promise<void>;
}) => Promise<void>;

/**
 * When an objective stopped being down, on or after `since`; null when that is
 * not known. Throws when the history cannot be read.
 */
export type SloRecoveryTimeResolver = (args: {
  systemId: string;
  /** Set for an SLO that measures one check. */
  configurationId: string | null;
  state: Exclude<SloMeasuredState, "down">;
  since: Date;
}) => Promise<Date | null>;

/** The names of the health checks assigned to a system, by check id. */
export type SloCheckNames = (args: {
  systemId: string;
}) => Promise<Record<string, string>>;

/** A system's live health: the overall status and the status of each check. */
export interface SloSystemHealth {
  /** Includes the health overrides of active incidents. */
  status: SystemHealthStatus;
  /** Only checks that run: a paused, disabled or removed check is not listed. */
  checkStatuses: ReadonlyArray<{
    configurationId: string;
    status: SystemHealthStatus;
  }>;
}

/**
 * What an SLO measures right now. `unmeasured` means that nothing reports: no
 * check, only paused checks, or no result yet. It is not an outage.
 */
export type SloMeasuredState = "up" | "down" | "unmeasured";

/** A status is an outage only when a check (or an incident) says so. */
export function toMeasuredState(
  status: SystemHealthStatus | undefined,
): SloMeasuredState {
  if (status === "healthy") return "up";
  return status === "degraded" || status === "unhealthy" ? "down" : "unmeasured";
}

/**
 * How long a recovery must be over before the periodic reconcile closes a
 * downtime by itself. The recovery event normally closes it within seconds.
 */
export const MISSED_RECOVERY_GRACE_MS = 2 * 60 * 1000;

/** Reads a system's live health. Throws when it cannot be read. */
type SloHealthReader = (systemId: string) => Promise<SloSystemHealth>;

/** The same answer for every question about one system, from one read. */
function readOncePerSystem(read: SloHealthReader): SloHealthReader {
  const reads = new Map<string, Promise<SloSystemHealth>>();
  return (systemId) => {
    const known = reads.get(systemId) ?? read(systemId);
    reads.set(systemId, known);
    return known;
  };
}

/** The part of an objective that says what it measures. */
type MeasuredObjective = Pick<
  SloObjective,
  "id" | "systemId" | "healthCheckConfigurationId"
>;

/** Who caused a downtime: the system itself, or a system it depends on. */
type DowntimeCause =
  | { type: "self" }
  | { type: "upstream"; upstreamSystemId: string };

/** Whether a recorded downtime already names this cause. */
function isAttributedTo({
  event,
  cause,
}: {
  event: Pick<SloDowntimeEvent, "attributionType" | "upstreamSystemId">;
  cause: DowntimeCause;
}): boolean {
  return (
    cause.type === event.attributionType &&
    (cause.type === "upstream" ? cause.upstreamSystemId : null) ===
      event.upstreamSystemId
  );
}

/**
 * Whether a downtime uses up the allowed downtime. A dependency listed under
 * "Never count these dependencies" never does, in every mode.
 */
export function countsTowardsBudget({
  objective,
  attributionType,
  upstreamSystemId,
}: {
  objective: Pick<SloObjective, "dependencyExclusion" | "excludedDependencyIds">;
  attributionType: string;
  upstreamSystemId: string | null | undefined;
}): boolean {
  if (attributionType === "self") return true;
  if (objective.dependencyExclusion !== "strict") return false;
  return !(
    upstreamSystemId && objective.excludedDependencyIds?.includes(upstreamSystemId)
  );
}

/**
 * Core SLO computation engine.
 *
 * Two responsibilities:
 * 1. Real-time event handler: reacts to SYSTEM_STATUS_CHANGED signals,
 *    creating/splitting/closing downtime events with correct attribution.
 * 2. Status computation: aggregates downtime events for API reads.
 */
export class SloEngine {
  private service: SloService;
  private signalService: SignalService;
  private logger: Logger;
  private advisoryLock: AdvisoryLockService | undefined;
  private _readSystemHealth: SloHealthReader | undefined;
  private _listUpstreamSystemIds:
    | ((systemId: string) => Promise<string[]>)
    | undefined;
  private _getRecoveryTimeAfter: SloRecoveryTimeResolver | undefined;
  private _getMaintenanceWindows:
    | ((args: {
        systemId: string;
        from: Date;
        to: Date;
      }) => Promise<Array<{ startAt: Date; endAt: Date; status: string }>>)
    | undefined;
  private _isIncidentOverrideActive:
    | ((args: { systemId: string }) => Promise<{ active: boolean }>)
    | undefined;
  private _getCheckNames: SloCheckNames | undefined;
  private _budgetWriter: SloBudgetWriter | undefined;

  constructor({ service, signalService, logger, advisoryLock }: {
    service: SloService;
    signalService: SignalService;
    logger: Logger;
    /**
     * Cross-pod advisory lock used to serialize the "open a downtime event if
     * none is open" critical section across the INDEPENDENT work-queue consumers
     * that can each open one (health-check `handleSystemDown`, the incident
     * channel `reconcileIncidentDowntime`, and `reconcileObjective`). Without it,
     * two near-simultaneous jobs (e.g. a health-check failure and the
     * auto-incident it triggers, possibly on different pods) both read zero open
     * events and both INSERT, producing two overlapping open events that
     * `getDowntimeForWindow` double-counts. Optional: unit tests run without it
     * (single process, no race), and the underlying write still succeeds.
     */
    advisoryLock?: AdvisoryLockService;
  }) {
    this.service = service;
    this.signalService = signalService;
    this.logger = logger;
    this.advisoryLock = advisoryLock;
  }

  /**
   * Set the reader of a system's live health. It must THROW when the health
   * cannot be read: a failed read says nothing about the system, so every
   * write below stops on it instead of taking it for "healthy" or "down".
   */
  setHealthReader(reader: SloHealthReader) {
    this._readSystemHealth = reader;
  }

  /**
   * Set the lookup of the systems a system depends on. It must throw when the
   * dependencies cannot be read.
   */
  setUpstreamResolver(resolver: (systemId: string) => Promise<string[]>) {
    this._listUpstreamSystemIds = resolver;
  }

  /**
   * Set the recovery-time resolver, used to close a downtime whose recovery
   * event never arrived at the moment the outage really ended.
   */
  setRecoveryTimeResolver(resolver: SloRecoveryTimeResolver) {
    this._getRecoveryTimeAfter = resolver;
  }

  /**
   * Set the resolver for the names of a system's health checks, so an SLO that
   * measures one check says which. Wired in afterPluginsReady. Without it, or
   * for a check that is gone, the name stays null and every surface says "one
   * check" (`sloCheckLabel`), never the whole system.
   */
  setCheckNamesResolver(resolver: SloCheckNames) {
    this._getCheckNames = resolver;
  }

  /** The name of the check an SLO measures; null when it measures the system. */
  async getCheckName({
    objective,
  }: {
    objective: Pick<SloObjective, "systemId" | "healthCheckConfigurationId">;
  }): Promise<string | null> {
    const checkId = objective.healthCheckConfigurationId;
    if (!checkId || !this._getCheckNames) return null;
    const names = await this._getCheckNames({ systemId: objective.systemId });
    return names[checkId] ?? null;
  }

  /**
   * Set the maintenance-windows resolver: given a system id and the budget
   * window `[from, to]`, return the maintenance windows OVERLAPPING that range
   * (with status). Used to subtract maintenance overlap from the error budget
   * when an objective has `excludeMaintenanceWindows`. The budget window is
   * TRAILING, so the resolver MUST include already-completed windows (the data
   * source does, filtering out only `cancelled`); the engine additionally drops
   * any `cancelled` window defensively before subtraction. Wired in
   * afterPluginsReady from the maintenance RPC client.
   */
  setMaintenanceWindowsResolver(
    resolver: (args: {
      systemId: string;
      from: Date;
      to: Date;
    }) => Promise<Array<{ startAt: Date; endAt: Date; status: string }>>,
  ) {
    this._getMaintenanceWindows = resolver;
  }

  /**
   * Set the incident-override resolver: given a system id, report whether an
   * incident currently forces a health override onto it (via
   * `IncidentApi.getActiveHealthOverrides`). Used ONLY to LABEL a new downtime
   * event's `source` when the cause cannot be inferred from the trigger edge
   * (the incident channel and objective-reconcile paths). The open/close
   * DECISIONS are driven by EFFECTIVE health (`setHealthReader`, which
   * already folds overrides), not by this resolver. Wired in afterPluginsReady
   * from the incident RPC client.
   */
  setIncidentOverrideResolver(
    resolver: (args: { systemId: string }) => Promise<{ active: boolean }>,
  ) {
    this._isIncidentOverrideActive = resolver;
  }

  /**
   * Set the budget writer: every downtime write (open, close, split, orphan
   * close / void) runs inside it, keyed by the objective whose error budget it
   * changes. Wired in afterPluginsReady to the `slo` entity's `handle.mutate`
   * so a budget crossing ("Error budget drops below X%") is detected on the
   * write that causes it. Without a writer the write runs directly.
   */
  setBudgetWriter(writer: SloBudgetWriter) {
    this._budgetWriter = writer;
  }

  /** Run a downtime write for one objective through the budget writer. */
  private async withBudgetWrite<T>({
    objectiveId,
    write,
  }: {
    objectiveId: string;
    write: () => Promise<T>;
  }): Promise<T> {
    const writer = this._budgetWriter;
    if (!writer) return write();
    let result: { value: T } | undefined;
    await writer({
      objectiveId,
      write: async () => {
        result = { value: await write() };
      },
    });
    if (!result) {
      throw new Error(
        "The SLO budget writer did not run the downtime write", {
        cause: { objectiveId },
      },
      );
    }
    return result.value;
  }

  // ===========================================================================
  // LIVE STATE
  // ===========================================================================

  /**
   * What this objective measures right now: its one health check, or the whole
   * system. An incident that sets a system's health changes the system, never
   * the result of a single check. Throws when the health cannot be read.
   */
  private async measure({
    objective,
    readHealth = this._readSystemHealth,
  }: {
    objective: MeasuredObjective;
    readHealth?: SloHealthReader;
  }): Promise<SloMeasuredState> {
    if (!readHealth) {
      throw new Error("The SLO engine has no health reader yet");
    }
    const health = await readHealth(objective.systemId);
    const checkId = objective.healthCheckConfigurationId;
    if (!checkId) return toMeasuredState(health.status);
    return toMeasuredState(
      health.checkStatuses.find((check) => check.configurationId === checkId)
        ?.status,
    );
  }

  /**
   * Who caused a downtime of this objective, from the live health of the
   * systems it depends on. `current` is kept while it is still down, so an
   * outage does not jump between two failing dependencies.
   */
  private async findCause({
    objective,
    current,
    readHealth = this._readSystemHealth,
  }: {
    objective: SloObjective;
    current?: string | null;
    readHealth?: SloHealthReader;
  }): Promise<DowntimeCause> {
    const listed = objective.excludedDependencyIds ?? [];
    const strict = objective.dependencyExclusion === "strict";
    // Counting everything leaves nothing to find out.
    if (strict && listed.length === 0) return { type: "self" };
    if (!readHealth || !this._listUpstreamSystemIds) {
      throw new Error("The SLO engine has no dependency lookup yet");
    }

    const upstreams = strict
      ? []
      : await this._listUpstreamSystemIds(objective.systemId);
    const candidates = [
      ...new Set([...(current ? [current] : []), ...listed, ...upstreams]),
    ].filter(
      (id) =>
        id !== objective.systemId &&
        (listed.includes(id) || upstreams.includes(id)),
    );
    const states = await Promise.all(
      candidates.map(async (id) => {
        const { status } = await readHealth(id);
        return { id, state: toMeasuredState(status) };
      }),
    );
    const failing = states.find(({ state }) => state === "down");
    return failing
      ? { type: "upstream", upstreamSystemId: failing.id }
      : { type: "self" };
  }

  // ===========================================================================
  // DOWNTIME OF ONE OBJECTIVE
  // ===========================================================================

  /** Serialize the downtime writes of one objective across pods. */
  private async lockedWrite<T>({
    objectiveId,
    write,
  }: {
    objectiveId: string;
    write: () => Promise<T>;
  }): Promise<T> {
    const advisoryLock = this.advisoryLock;
    // The budget writer wraps the LOCK, never the other way round: it reads
    // the budget (which may RPC), and no non-DB await may run inside the lock
    // transaction.
    return this.withBudgetWrite({
      objectiveId,
      write: () =>
        advisoryLock
          ? advisoryLock.withXactLock({
              key: `slo.downtime-open:${objectiveId}`,
              fn: write,
            })
          : write(),
    });
  }

  /**
   * Make sure a downtime that began at `at` is recorded. Idempotent: an open
   * event, or one that already covers `at` (a redelivered change), is left
   * alone. The check and the insert run under the objective's lock, so the
   * health and the incident channel can never both open one.
   */
  private async ensureOpen({
    objective,
    at,
    source,
  }: {
    objective: SloObjective;
    at: Date;
    source?: DowntimeSource;
  }): Promise<boolean> {
    if (await this.service.hasDowntimeAt({ objectiveId: objective.id, at })) {
      return false;
    }
    // Resolved OUTSIDE the lock: both may RPC.
    const cause = await this.findCause({ objective });
    const resolvedSource =
      source ?? (await this.resolveDowntimeSource({ systemId: objective.systemId }));

    const opened = await this.lockedWrite({
      objectiveId: objective.id,
      write: async () => {
        if (await this.service.hasDowntimeAt({ objectiveId: objective.id, at })) {
          return false;
        }
        await this.service.openDowntimeEvent({
          objectiveId: objective.id,
          systemId: objective.systemId,
          startTime: at,
          attributionType: cause.type,
          upstreamSystemId:
            cause.type === "upstream" ? cause.upstreamSystemId : undefined,
          source: resolvedSource,
        });
        return true;
      },
    });
    if (opened) {
      this.logger.info(
        `SLO ${objective.id}: Downtime started (attribution: ${cause.type}, source: ${resolvedSource})`,
      );
    }
    return opened;
  }

  /**
   * Attribute an ongoing downtime to whoever causes it now. The part before
   * `at` keeps its attribution: the open event ends there and a new one starts.
   */
  private async updateCause({
    objective,
    events,
    at,
  }: {
    objective: SloObjective;
    events: SloDowntimeEvent[];
    at: Date;
  }): Promise<boolean> {
    let changed = false;
    for (const event of events) {
      const cause = await this.findCause({
        objective,
        current: event.upstreamSystemId,
      });
      if (isAttributedTo({ event, cause })) continue;
      const upstreamSystemId =
        cause.type === "upstream" ? cause.upstreamSystemId : null;
      const split = await this.lockedWrite({
        objectiveId: objective.id,
        write: () =>
          this.service.splitDowntimeEvent({
            id: event.id,
            at,
            attributionType: cause.type,
            upstreamSystemId,
          }),
      });
      if (!split) continue;
      changed = true;
      this.logger.info(
        `SLO ${objective.id}: downtime is now attributed to ${upstreamSystemId ?? "the system itself"}`,
      );
    }
    return changed;
  }

  /** Close open events at `endTime` and say whether any was closed. */
  private async closeEvents({
    events,
    endTime,
  }: {
    events: SloDowntimeEvent[];
    endTime: Date;
  }): Promise<boolean> {
    let changed = false;
    for (const event of events) {
      const closed = await this.lockedWrite({
        objectiveId: event.objectiveId,
        write: () => this.service.closeDowntimeEvent({ id: event.id, endTime }),
      });
      // Another worker closed it first.
      if (!closed) continue;
      changed = true;
      this.logger.info(
        `SLO event ${event.id}: Closed (${event.attributionType}, source=${event.source ?? "healthcheck"})`,
      );
    }
    return changed;
  }

  /**
   * Bring the recorded downtime of one objective in line with what it measures
   * right now. `at` is when the change behind this call happened.
   *
   * Without `at` this is a repair (the periodic reconcile): the event that
   * should have closed or opened the downtime never arrived. A downtime is
   * then closed at the time the outage really ended.
   */
  private async sync({
    objective,
    at,
    onlyIf,
  }: {
    objective: SloObjective;
    at?: Date;
    /** Do nothing unless this is what the objective measures right now. */
    onlyIf?: SloMeasuredState;
  }): Promise<void> {
    const state = await this.measure({ objective });
    if (onlyIf && state !== onlyIf) return;
    const open = await this.service.getOpenDowntimeEventsForObjective({
      objectiveId: objective.id,
    });
    const now = new Date();

    let changed: boolean;
    if (state === "down") {
      changed =
        open.length > 0
          ? await this.updateCause({ objective, events: open, at: at ?? now })
          : await this.ensureOpen({ objective, at: at ?? now });
    } else if (at) {
      changed = await this.closeEvents({
        // An event that began after this change belongs to a later outage.
        events: open.filter((event) => event.startTime <= at),
        endTime: at,
      });
    } else {
      changed = await this.closeMissedRecoveries({ objective, state, open, now });
    }
    if (changed) await this.announce({ objective });
  }

  /**
   * Whether the recorded downtime of an objective already matches the health
   * that `readHealth` gives.
   */
  private async isInLine({
    objective,
    readHealth,
  }: {
    objective: SloObjective;
    readHealth: SloHealthReader;
  }): Promise<boolean> {
    const state = await this.measure({ objective, readHealth });
    const open = await this.service.getOpenDowntimeEventsForObjective({
      objectiveId: objective.id,
    });
    if (state !== "down") return open.length === 0;
    if (open.length === 0) return false;
    for (const event of open) {
      const cause = await this.findCause({
        objective,
        current: event.upstreamSystemId,
        readHealth,
      });
      if (!isAttributedTo({ event, cause })) return false;
    }
    return true;
  }

  private async closeMissedRecoveries({
    objective,
    state,
    open,
    now,
  }: {
    objective: SloObjective;
    state: Exclude<SloMeasuredState, "down">;
    open: SloDowntimeEvent[];
    now: Date;
  }): Promise<boolean> {
    let changed = false;
    for (const event of open) {
      // The end of an incident is not in the check history, where the system
      // was healthy all along. It ended since the last reconcile at the latest.
      const recoveredAt =
        event.source === "incident" || !this._getRecoveryTimeAfter
          ? null
          : await this._getRecoveryTimeAfter({
              systemId: objective.systemId,
              configurationId: objective.healthCheckConfigurationId,
              state,
              since: event.startTime,
            });
      const endTime = recoveredAt ?? now;
      // Leave a fresh recovery to the event that announces it.
      if (
        recoveredAt &&
        now.getTime() - recoveredAt.getTime() < MISSED_RECOVERY_GRACE_MS
      ) {
        continue;
      }
      if (await this.closeEvents({ events: [event], endTime })) {
        changed = true;
        this.logger.info(
          `SLO ${objective.id}: closed downtime event ${event.id} at ${endTime.toISOString()}, its recovery was missed`,
        );
      }
    }
    return changed;
  }

  /** Tell open pages that the numbers of an objective moved. */
  private async announce({
    objective,
  }: {
    objective: SloObjective;
  }): Promise<void> {
    await this.signalService.broadcast({
      signal: SLO_STATUS_CHANGED,
      payload: {
        systemId: objective.systemId,
        objectiveId: objective.id,
      },
    });
  }

  /**
   * Label a new downtime event's cause. "incident" when an incident sets the
   * health of the system, otherwise "healthcheck". Only a label: whether the
   * system is down is decided from its live health.
   */
  private async resolveDowntimeSource({
    systemId,
  }: {
    systemId: string;
  }): Promise<DowntimeSource> {
    if (this._isIncidentOverrideActive) {
      try {
        const { active } = await this._isIncidentOverrideActive({ systemId });
        if (active) return "incident";
      } catch {
        // Best-effort label, not a decision: fall back to "healthcheck".
      }
    }
    return "healthcheck";
  }

  // ===========================================================================
  // ENTRY POINTS
  // ===========================================================================

  /**
   * Bring one objective in line with the live health: after it was created or
   * edited, and before the values of the day are stored. Records a downtime that is already
   * going on, closes one whose recovery was missed, and re-attributes one after
   * the rules of the objective changed. Throws, and changes nothing, when the
   * health cannot be read.
   */
  async reconcileObjective({
    objective,
  }: {
    objective: SloObjective;
  }): Promise<void> {
    if (!this._readSystemHealth) {
      // Before afterPluginsReady. The periodic reconcile catches up.
      this.logger.debug(
        `SLO ${objective.id}: reconcileObjective skipped, no health reader set`,
      );
      return;
    }
    await this.sync({ objective });
  }

  /**
   * {@link reconcileObjective} for many objectives (the periodic reconcile). One
   * objective's failure never stops the others.
   *
   * The health of a system is read once to find out which of its objectives
   * need a repair, normally none. A repair reads the health again: the system
   * may have changed since, and its own change event is already handled. Writing
   * from the shared health would then record an outage that is over.
   */
  async reconcileObjectives({
    objectives,
    onError,
  }: {
    objectives: readonly SloObjective[];
    onError?: (args: { objectiveId: string; error: unknown }) => void;
  }): Promise<void> {
    if (!this._readSystemHealth) {
      this.logger.debug("SLO: periodic reconcile skipped, no health reader set");
      return;
    }
    const bySystem = Map.groupBy(objectives, (objective) => objective.systemId);
    for (const sameSystem of bySystem.values()) {
      const readHealth = readOncePerSystem(this._readSystemHealth);
      for (const objective of sameSystem) {
        try {
          if (await this.isInLine({ objective, readHealth })) continue;
          await this.sync({ objective });
        } catch (error) {
          onError?.({ objectiveId: objective.id, error });
        }
      }
    }
  }

  /**
   * Handle a health change of a system (or of one of its environments).
   *
   * A downtime of the whole system is opened from the change itself, so an
   * outage that is over before this runs is still recorded; its own recovery
   * change closes it. Everything else follows the live health, which also
   * knows about active incidents.
   */
  async handleHealthChange({
    systemId,
    status,
    at,
  }: {
    systemId: string;
    /** The new status; undefined when the health record is gone. */
    status: SystemHealthStatus | undefined;
    at: Date;
  }): Promise<void> {
    const objectives = await this.service.getObjectivesForSystem({ systemId });
    const isDown = toMeasuredState(status) === "down";
    for (const objective of objectives) {
      if (isDown && !objective.healthCheckConfigurationId) {
        const opened = await this.ensureOpen({
          objective,
          at,
          source: "healthcheck",
        });
        if (opened) await this.announce({ objective });
        continue;
      }
      await this.sync({ objective, at });
    }
  }

  /**
   * Handle one finished run of a check, for the objectives that measure only
   * that check. A check can fail or recover without changing the health of its
   * system, so system health changes do not cover them.
   */
  async handleCheckRun({
    systemId,
    configurationId,
    runStatus,
    at,
  }: {
    systemId: string;
    configurationId: string;
    runStatus: SystemHealthStatus;
    at: Date;
  }): Promise<void> {
    const objectives = await this.service.getObjectivesForCheck({
      systemId,
      configurationId,
    });
    for (const objective of objectives) {
      // One result may not be enough to change the check's status. A result
      // that disagrees with the live status did not cause it.
      await this.sync({ objective, at, onlyIf: toMeasuredState(runStatus) });
    }
  }

  /**
   * Reconcile a system's downtime after an incident was created, changed,
   * resolved or deleted. An incident that sets the system's health opens a
   * downtime; when it ends and nothing else fails, the downtime closes.
   */
  async reconcileIncidentDowntime({
    systemId,
  }: {
    systemId: string;
  }): Promise<void> {
    if (!this._readSystemHealth) {
      this.logger.debug(
        `SLO: reconcileIncidentDowntime(${systemId}) skipped, no health reader set`,
      );
      return;
    }
    const objectives = await this.service.getObjectivesForSystem({ systemId });
    for (const objective of objectives) {
      // An incident says nothing about the result of a single check.
      if (objective.healthCheckConfigurationId) continue;
      await this.sync({ objective, at: new Date() });
    }
  }

  /**
   * Handle a health change of a system others depend on: re-attribute every
   * ongoing downtime it may explain, or no longer explains.
   */
  async handleUpstreamChange({
    upstreamSystemId,
    downstreamSystemIds,
    at,
  }: {
    upstreamSystemId: string;
    downstreamSystemIds: string[];
    at: Date;
  }): Promise<void> {
    const affected = await this.service.listObjectivesWithOpenDowntimeAffectedBy({
      upstreamSystemId,
      downstreamSystemIds,
    });
    for (const objective of affected) {
      const open = await this.service.getOpenDowntimeEventsForObjective({
        objectiveId: objective.id,
      });
      // The live health may be a moment ahead of this change. An event that
      // began after it is attributed as a whole.
      if (await this.updateCause({ objective, events: open, at })) {
        await this.announce({ objective });
      }
    }
  }

  /** Re-evaluate and publish an objective's budget without a downtime write. */
  async publishBudget({ objectiveId }: { objectiveId: string }): Promise<void> {
    await this.withBudgetWrite({ objectiveId, write: async () => {} });
  }

  // ===========================================================================
  // STATUS COMPUTATION
  // ===========================================================================

  /**
   * Compute the current SLO status for display.
   * Reads from pre-computed downtime events — fast O(events-in-window).
   */
  async computeStatus({
    objective,
    requireComplete = false,
  }: {
    objective: SloObjective;
    /**
     * Throw when something the numbers depend on cannot be read. Set it for
     * numbers that are stored or announced. A page read leaves it off and shows
     * the best answer from what is recorded.
     */
    requireComplete?: boolean;
  }): Promise<SloStatus> {
    const now = new Date();
    const windowStart = new Date(
      now.getTime() - objective.windowDays * 24 * 60 * 60 * 1000,
    );

    // LIVE HEALTH IS AUTHORITATIVE for "currently down". A stored open downtime
    // event is only real ongoing downtime if the system is actually down right
    // now - never trusted on its own. This makes the SLO numbers immune to a
    // drifted/orphaned event log: a healthy system can never read breaching or
    // degraded from a stale open row, by construction. The health check is
    // gated on there being open events at all, so the common (no-open-event)
    // path does no extra work. This method stays side-effect-free (the reactive
    // `slo` entity reads through it); orphan rows are voided by the daily job.
    const openEvents = await this.service.getOpenDowntimeEventsForObjective({
      objectiveId: objective.id,
    });
    let currentlyDown = openEvents.length > 0;
    if (currentlyDown && this._readSystemHealth) {
      try {
        currentlyDown = (await this.measure({ objective })) === "down";
      } catch (error) {
        if (requireComplete) throw error;
        // Not known right now: the recorded downtime is the best answer.
        this.logger.warn(
          `SLO ${objective.id}: could not read the current health, using the recorded downtime`,
          { error },
        );
      }
    }

    // Planned maintenance exclusion (opt-in per objective). Subtract the
    // portion of any downtime that overlaps a non-cancelled maintenance window
    // on the system. The resolver is wired in afterPluginsReady; when it is
    // absent (e.g. before ready) exclusion is simply skipped.
    let maintenanceWindows:
      | Array<{ startAt: Date; endAt: Date }>
      | undefined;
    if (objective.excludeMaintenanceWindows && this._getMaintenanceWindows) {
      try {
        const windows = await this._getMaintenanceWindows({
          systemId: objective.systemId,
          from: windowStart,
          to: now,
        });
        maintenanceWindows = windows
          .filter((w) => w.status !== "cancelled")
          .map((w) => ({ startAt: w.startAt, endAt: w.endAt }));
      } catch (error) {
        if (requireComplete) throw error;
        this.logger.warn(
          `SLO ${objective.id}: could not read the planned maintenance of system ${objective.systemId}`,
          { error },
        );
      }
    }

    const downtime = await this.service.getDowntimeForWindow({
      objectiveId: objective.id,
      windowStart,
      windowEnd: now,
      includeOpen: currentlyDown,
      maintenanceWindows,
    });

    const totalWindowMinutes = objective.windowDays * 24 * 60;
    const allowedDowntimeMinutes =
      ((100 - objective.target) / 100) * totalWindowMinutes;

    const consumedMinutes = downtime.entries
      .filter((entry) => countsTowardsBudget({ objective, ...entry }))
      .reduce((sum, entry) => sum + entry.totalMinutes, 0);

    const remainingMinutes = Math.max(0, allowedDowntimeMinutes - consumedMinutes);
    // A 100% target allows nothing, so any downtime uses all of it up.
    const nothingAllowedPercent = consumedMinutes > 0 ? 0 : 100;
    const remainingPercent =
      allowedDowntimeMinutes > 0
        ? (remainingMinutes / allowedDowntimeMinutes) * 100
        : nothingAllowedPercent;

    const effectiveAvailability =
      totalWindowMinutes > 0
        ? ((totalWindowMinutes - consumedMinutes) / totalWindowMinutes) * 100
         
        : null;

    const strictAvailability =
      totalWindowMinutes > 0
        ? ((totalWindowMinutes - downtime.totalMinutes) / totalWindowMinutes) * 100
         
        : null;

    // Burn rate: how fast are we consuming budget relative to the window?
    const elapsedDays = Math.max(
      (now.getTime() - windowStart.getTime()) / (24 * 60 * 60 * 1000),
      1,
    );
    const expectedConsumption =
      (elapsedDays / objective.windowDays) * allowedDowntimeMinutes;
    const burnRate =
       
      expectedConsumption > 0 ? consumedMinutes / expectedConsumption : null;

    // "Degraded" (open downtime) requires BOTH that the system is currently
    // down AND that an open event counts toward this objective's budget. In
    // self-only mode an open upstream outage is excluded; and a stale open event
    // on a now-healthy system (currentlyDown === false) never counts - so the
    // SLO can never read available-and-degraded at once.
    const budgetRelevantOpenEvents = currentlyDown
      ? openEvents.filter((event) => countsTowardsBudget({ objective, ...event }))
      : [];

    // Build attribution breakdown
    const attribution = downtime.entries.map((entry) => ({
      sourceType: entry.attributionType as "self" | "upstream",
      systemId: entry.upstreamSystemId ?? undefined,
      systemName: entry.upstreamSystemName ?? undefined,
      minutes: entry.totalMinutes,
    }));

    return {
      objectiveId: objective.id,
      systemId: objective.systemId,
      target: objective.target,
      windowDays: objective.windowDays,
      healthCheckConfigurationId: objective.healthCheckConfigurationId,
      healthCheckConfigurationName: await this.getCheckName({ objective }),
      currentAvailability: effectiveAvailability,
      strictAvailability,
      errorBudgetTotalMinutes: allowedDowntimeMinutes,
      errorBudgetConsumedMinutes: consumedMinutes,
      errorBudgetConsumedStrictMinutes: downtime.totalMinutes,
      errorBudgetRemainingMinutes: remainingMinutes,
      errorBudgetRemainingPercent: remainingPercent,
      burnRate,
      dependencyExclusion: objective.dependencyExclusion,
      isBreaching: effectiveAvailability !== null && effectiveAvailability < objective.target,
      hasOpenDowntime: budgetRelevantOpenEvents.length > 0,
      attribution,
    };
  }
}
