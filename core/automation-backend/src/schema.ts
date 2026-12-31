import {
  pgTable,
  text,
  timestamp,
  jsonb,
  integer,
  index,
  uniqueIndex,
  boolean,
  primaryKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type {
  AutomationDefinition,
  RunSubject,
} from "@checkstack/automation-common";
import type { Actor } from "@checkstack/common";

/** `automation_runs.queued_event`. */
export interface QueuedRunEvent {
  actor: Actor;
  /** The service account the event was admitted for. */
  runAsApplicationId: string | null;
}

/**
 * Automations — top-level entity. The `definition` column holds the full
 * `AutomationDefinitionSchema`-validated JSON (triggers, conditions,
 * actions, mode).
 */
export const automations = pgTable(
  "automations",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text("name").notNull(),
    description: text("description"),
    /**
     * Optional grouping label (HA-style "category"). A row field like
     * name/description — NOT part of the definition JSON. `group` is a SQL
     * reserved word; drizzle quotes the column name so it is safe.
     */
    group: text("group"),
    /** "enabled" | "disabled" */
    status: text("status").notNull().default("enabled"),
    /**
     * An AutomationDefinition: zod-checked on write, and re-parsed on read
     * (`AutomationDefinitionSchema`) because stored JSON may predate a schema
     * change.
     */
    definition: jsonb("definition").notNull().$type<AutomationDefinition>(),
    /**
     * Id of the application (service account) this automation runs as. Every
     * data-access call an action makes authenticates as this bounded identity.
     * Nullable for legacy rows predating this column; such an automation fails
     * to run until a service account is assigned (no fallback to god mode).
     */
    runAsApplicationId: text("run_as_application_id"),
    /**
     * Origin marker. Set to "migrated-subscription:<id>" for rows produced
     * by the webhook-subscription auto-migration, or "gitops:<provider>"
     * for declaratively managed automations.
     */
    managedBy: text("managed_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    /**
     * Events that started no run because the mode or the queue limit turned
     * them away. Starts over when the run settings of the definition change.
     */
    skippedCount: integer("skipped_count").notNull().default(0),
    lastSkippedAt: timestamp("last_skipped_at"),
    /**
     * True when the definition mentions a secret reference (`${{ secrets.NAME }}`
     * or a `secretEnv` mapping). Generated, so it can never drift from the
     * definition. The secret-usage contributor reads only these rows (a partial
     * index) instead of scanning every automation.
     */
    referencesSecrets: boolean("references_secrets").generatedAlwaysAs(
      sql`(("definition")::text LIKE '%secrets.%' OR ("definition")::text LIKE '%secretEnv%')`,
    ),
  },
  (t) => ({
    referencesSecretsIdx: index("automations_references_secrets_idx")
      .on(t.id)
      .where(sql`${t.referencesSecrets}`),
    statusIdx: index("automations_status_idx").on(t.status),
    managedByIdx: index("automations_managed_by_idx").on(t.managedBy),
    groupIdx: index("automations_group_idx").on(t.group),
  }),
);

/**
 * Automation runs — one row per dispatch. Captures the originating
 * trigger, the payload it carried, and the durable context key for the
 * run scope (typically `incidentId`).
 */
export const automationRuns = pgTable(
  "automation_runs",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    automationId: text("automation_id")
      .notNull()
      .references(() => automations.id, { onDelete: "cascade" }),
    /** Discriminator chosen at definition time. */
    triggerId: text("trigger_id").notNull(),
    /** Fully qualified event id (e.g. "incident.incident.created"). */
    triggerEventId: text("trigger_event_id").notNull(),
    /** Version of the trigger's payload schema `triggerPayload` was written at (1 before versioning). */
    triggerPayloadVersion: integer("trigger_payload_version").notNull().default(1),
    triggerPayload: jsonb("trigger_payload")
      .notNull()
      .$type<Record<string, unknown>>(),
    /** Durable key linking the run to a domain entity. Nullable. */
    contextKey: text("context_key"),
    /**
     * The delivery that started this run, unique per automation: an event the
     * queue delivers again (a retry, a pod that died) must not start a second
     * run. Null for manual runs and for runs from before this column.
     */
    dispatchKey: text("dispatch_key"),
    /**
     * The run's subject: the systems the run is about ("This run's system"),
     * resolved at run start from the outcome trigger's anchor or the
     * trigger's system, widened later from an artifact's entity refs. Null for
     * runs created before subjects existed.
     */
    subject: jsonb("subject").$type<RunSubject>(),
    /**
     * Every system this run is or was about: the systems of its subject when it
     * started plus those a step added later. Only grows, so a run stays listed
     * for a system after a step moved it on. What "runs of this system" reads;
     * `context_key` is only the system for triggers about exactly one.
     */
    systemIds: text("system_ids").array().notNull().default(sql`'{}'::text[]`),
    /** "pending" | "running" | "waiting" | "success" | "failed" | "cancelled" | "skipped" */
    status: text("status").notNull().default("pending"),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at").defaultNow().notNull(),
    finishedAt: timestamp("finished_at"),
    /**
     * When a `queued` mode run arrived while another run was active (database
     * clock, UTC). The waiting runs of a bucket start in this order; status
     * `pending` marks them. Null for runs that never waited.
     */
    queuedAt: timestamp("queued_at"),
    /** What a waiting run needs to start that no other column keeps. */
    queuedEvent: jsonb("queued_event").$type<QueuedRunEvent>(),
  },
  (t) => ({
    /** The waiting runs (`queued` mode): the next one of a bucket. */
    queuedIdx: index("automation_runs_queued_idx")
      .on(t.automationId, t.contextKey, t.queuedAt)
      .where(sql`${t.status} = 'pending'`),
    automationIdx: index("automation_runs_automation_idx").on(
      t.automationId,
      t.startedAt,
    ),
    statusIdx: index("automation_runs_status_idx").on(t.status),
    dispatchKeyUnique: uniqueIndex("automation_runs_dispatch_key_unique").on(
      t.automationId,
      t.dispatchKey,
    ),
    contextKeyIdx: index("automation_runs_context_key_idx").on(
      t.automationId,
      t.contextKey,
    ),
    // Runs for one system (the system hub's Automations tab and recent
    // changes): `context_key` is the system id for system triggers.
    contextStartedIdx: index("automation_runs_context_started_idx").on(
      t.contextKey,
      t.startedAt.desc(),
    ),
    systemIdsIdx: index("automation_runs_system_ids_idx").using("gin", t.systemIds),
    /** Run retention: finished runs older than the cutoff (`retention.ts`). */
    finishedIdx: index("automation_runs_finished_idx").on(t.finishedAt),
  }),
);

/**
 * Run steps — one row per attempted action node. `actionPath` is the
 * hierarchical path inside the action tree (e.g.
 * "actions[0].choose[1].then[2]") so we can correlate logs back to the
 * editor card.
 */
export const automationRunSteps = pgTable(
  "automation_run_steps",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    runId: text("run_id")
      .notNull()
      .references(() => automationRuns.id, { onDelete: "cascade" }),
    actionPath: text("action_path").notNull(),
    /** Operator-assigned action id, if any. */
    actionId: text("action_id"),
    /** Discriminator kind: "action" | "choose" | "parallel" | … */
    actionKind: text("action_kind").notNull(),
    /** Fully qualified action id for provider-action steps. */
    providerActionId: text("provider_action_id"),
    /** "pending" | "running" | "success" | "failed" | "skipped" | "waiting" */
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    errorMessage: text("error_message"),
    resultPayload: jsonb("result_payload").$type<Record<string, unknown>>(),
    startedAt: timestamp("started_at").defaultNow().notNull(),
    finishedAt: timestamp("finished_at"),
  },
  (t) => ({
    runIdx: index("automation_run_steps_run_idx").on(t.runId),
    // "Which of these runs had a failed step": few rows, read for every list.
    failedIdx: index("automation_run_steps_failed_idx")
      .on(t.runId)
      .where(sql`${t.status} = 'failed'`),
  }),
);

/**
 * Artifacts — typed payloads actions persist for downstream lookup.
 *
 * Lookup keys:
 *   - `(automationId, contextKey, artifactType)` — "give me the most recent
 *     jira.issue artifact for incident X in automation Y"
 *   - `(automationId, actionId)` — "give me what action Z produced"
 */
export const automationArtifacts = pgTable(
  "automation_artifacts",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    automationId: text("automation_id")
      .notNull()
      .references(() => automations.id, { onDelete: "cascade" }),
    runId: text("run_id")
      .notNull()
      .references(() => automationRuns.id, { onDelete: "cascade" }),
    stepId: text("step_id")
      .notNull()
      .references(() => automationRunSteps.id, { onDelete: "cascade" }),
    /** Operator-assigned action id, if any. */
    actionId: text("action_id"),
    /** Fully qualified artifact type (e.g. "jira.issue"). */
    artifactType: text("artifact_type").notNull(),
    /** Artifact data, validated against the type's zod schema before insert. */
    data: jsonb("data").notNull().$type<Record<string, unknown>>(),
    /**
     * Version of the artifact type's schema the `data` was written at. Rows
     * that predate versioning are version 1. An older row is migrated to the
     * type's current version when an action consumes it.
     */
    schemaVersion: integer("schema_version").notNull().default(1),
    /** Durable lookup key (typically `incidentId`). */
    contextKey: text("context_key"),
    /**
     * Stable identity: what the artifact is about. The run's system when the
     * run was about exactly one, else its context key, unless the producing
     * action set one. `find_artifact` / `listArtifacts` filter on it.
     */
    key: text("key"),
    /**
     * `<entity kind>:<entity id>` for an artifact whose type declares a
     * lifecycle (`closesWhen`): the entity change that ends it closes every
     * open artifact with this marker in one indexed update. Null otherwise.
     */
    lifecycleEntity: text("lifecycle_entity"),
    /**
     * Set when the artifact closes: by its type's lifecycle (the entity it
     * tracks reached a final state) or by a `close_artifact` step.
     */
    closedAt: timestamp("closed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    /**
     * Powers "find the most recent jira.issue for incident X" — the
     * default lookup when an action declares `consumes`.
     */
    contextLookupIdx: index(
      "automation_artifacts_context_lookup_idx",
    ).on(t.automationId, t.contextKey, t.artifactType, t.createdAt),
    /** Powers per-action lookup (`artifacts.<actionId>` references). */
    actionLookupIdx: index("automation_artifacts_action_lookup_idx").on(
      t.automationId,
      t.actionId,
      t.createdAt,
    ),
    /** Used by close actions to filter "still open" artifacts. */
    openIdx: index("automation_artifacts_open_idx").on(
      t.automationId,
      t.closedAt,
    ),
    /**
     * `find_artifact` within one automation ("the newest open Jira issue for
     * system X") and `listArtifacts` filtered by automation + type + key.
     */
    automationTypeKeyIdx: index(
      "automation_artifacts_automation_type_key_idx",
    ).on(t.automationId, t.artifactType, t.key, t.createdAt),
    /** `find_artifact` across automations (`any_automation`) by type + key. */
    typeKeyIdx: index("automation_artifacts_type_key_idx").on(
      t.artifactType,
      t.key,
      t.createdAt,
    ),
    /** `listArtifacts` of one automation, newest first. */
    automationCreatedIdx: index(
      "automation_artifacts_automation_created_idx",
    ).on(t.automationId, t.createdAt),
    /**
     * The lifecycle close: every OPEN artifact tracking one entity. Partial,
     * so closed rows never bloat it.
     */
    lifecycleOpenIdx: index("automation_artifacts_lifecycle_open_idx")
      .on(t.lifecycleEntity)
      .where(sql`${t.closedAt} IS NULL`),
    /**
     * A run's artifacts (run detail) and the cascade when run retention
     * deletes a run.
     */
    runIdx: index("automation_artifacts_run_idx").on(t.runId),
    /** The cascade when a run's steps are deleted. */
    stepIdx: index("automation_artifacts_step_idx").on(t.stepId),
    /**
     * Newest artifact per (automation, context key, action): earlier-run
     * seeding (`findLatestPerAction`) and the run-retention keep rule.
     */
    contextActionIdx: index("automation_artifacts_context_action_idx").on(
      t.automationId,
      t.contextKey,
      t.actionId,
      t.createdAt,
    ),
  }),
);

/**
 * Wait locks — durable bookkeeping for any kind of suspended run.
 *
 *   - `kind = "trigger"`: classic `wait_for_trigger`. Resumed by the
 *     trigger fan-in when a matching event arrives.
 *   - `kind = "delay"`: durable replacement for `setTimeout`. The dispatch
 *     engine persists the lock and enqueues a `automation-delay` queue
 *     job with `startDelay`; the queue consumer resumes the run on
 *     firing. The stalled-run sweeper also catches expired delay locks
 *     in case the queue job is lost.
 *
 * Either kind survives process restarts and horizontal scaling: the
 * lock is the source of truth, the queue / hook is the wake-up signal.
 */
export const automationWaitLocks = pgTable(
  "automation_wait_locks",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    runId: text("run_id")
      .notNull()
      .references(() => automationRuns.id, { onDelete: "cascade" }),
    /** Action path of the suspended node — used to resume from the next sibling. */
    actionPath: text("action_path").notNull(),
    /**
     * Discriminator:
     *   - "trigger" — wait_for_trigger (woken by a matching event)
     *   - "delay"   — queue-backed sleep
     *   - "until"   — wait_until: re-checked when its state changes
     *   - "retry"   — a step that failed for now and runs again (the path is the
     *                 step itself, not one that is done)
     */
    kind: text("kind").notNull().default("trigger"),
    /**
     * Fully qualified event id being awaited (only meaningful when
     * kind = "trigger"). For "delay" / "until" a synthetic marker.
     */
    eventId: text("event_id").notNull(),
    /** Optional context-key filter (e.g. same incidentId). */
    contextKey: text("context_key"),
    /** Optional template that must evaluate truthy on the arriving payload. */
    filterTemplate: text("filter_template"),
    /**
     * Config for `kind = "until"` — the condition to re-evaluate, the
     * poll interval, and the timeout behavior. JSON because the
     * condition may be a structured object, not just a template string.
     */
    waitConfig: jsonb("wait_config").$type<Record<string, unknown>>(),
    /**
     * Absolute deadline. For `kind = "trigger"`: nullable; if set, the
     * sweeper fails the run when exceeded. For `kind = "delay"`:
     * required; the firing time after which the run should resume even
     * if the queue job is lost. For `kind = "until"`: optional wait
     * deadline (null = wait forever); the sweeper re-ticks "until" locks
     * regardless, so a lost re-check job still self-heals.
     */
    timeoutAt: timestamp("timeout_at"),
    /**
     * Set once the wait is over: when that was. The run continues from here as
     * soon as nothing else executes it, so a wake that comes while another
     * branch still runs is not lost.
     */
    wokenAt: timestamp("woken_at"),
    /** The event that ended the wait, for `resume.payload`. */
    wakePayload: jsonb("wake_payload").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    /** Powers "any wait locks for this incoming event + context?" */
    eventLookupIdx: index("automation_wait_locks_event_lookup_idx").on(
      t.eventId,
      t.contextKey,
    ),
    /** Powers periodic timeout sweep. */
    timeoutIdx: index("automation_wait_locks_timeout_idx").on(t.timeoutAt),
    /** Powers the run-detail UI's "what are we waiting on?" view. */
    runIdx: index("automation_wait_locks_run_idx").on(t.runId),
    /** Powers the sweeper's "re-tick all until locks" scan. */
    kindIdx: index("automation_wait_locks_kind_idx").on(t.kind),
  }),
);

/**
 * Per-run durable execution state.
 *
 * Updated after every successfully-completed step (and again on
 * suspension) so a future process can resume a run from exactly where
 * the prior process left off.
 *
 *   - `scopeSnapshot` — JSON-encoded variable scope (`trigger`, `variables`,
 *     `artifacts`, plus helpers) sufficient to seed a fresh
 *     `DispatchContext` on resume.
 *   - `lastActionPath` — path of the most recently completed action; the
 *     walker resumes from the next sibling after this.
 *   - `lastHeartbeatAt` — bumped on every step write. The stalled-run
 *     sweeper uses this to identify runs that look dead.
 *
 * One row per active or waiting run. Cleared on terminal status.
 */
export const automationRunState = pgTable(
  "automation_run_state",
  {
    runId: text("run_id")
      .primaryKey()
      .references(() => automationRuns.id, { onDelete: "cascade" }),
    scopeSnapshot: jsonb("scope_snapshot")
      .notNull()
      .$type<Record<string, unknown>>(),
    /**
     * The scope of every `repeat` iteration in progress, by the path of its
     * step list. Variables and step results of an iteration live here, not in
     * `scopeSnapshot`.
     */
    iterationScopes: jsonb("iteration_scopes").$type<
      Record<string, Record<string, unknown>>
    >(),
    lastActionPath: text("last_action_path"),
    /**
     * Who executes the run right now (a random token per execution), renewed
     * with `lastHeartbeatAt`. Null while the run waits. An execution that finds
     * another owner, or no row, stops.
     */
    owner: text("owner"),
    lastHeartbeatAt: timestamp("last_heartbeat_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    /**
     * Powers the stalled-run sweeper: scan runs whose heartbeat is older
     * than the threshold.
     */
    heartbeatIdx: index("automation_run_state_heartbeat_idx").on(
      t.lastHeartbeatAt,
    ),
  }),
);

/**
 * Pre-run dwell timers — the durable backing for a trigger's `for:`
 * dwell ("fire only if the matched state still holds after Y").
 *
 * A dwell is a property of the *trigger* and arms BEFORE any run exists,
 * so it cannot reuse `automation_wait_locks` (whose `runId` is NOT NULL).
 * The row is the source of truth; an `automation-dwell` queue job is just
 * the wake signal. Cancellation is DB-side (delete the row) — the queue
 * job pops later and no-ops because the row is gone (constraint 2).
 *
 *   - `armedStatus` — the status snapshotted at arm time; the expiry
 *     re-confirm proceeds only if the system is still in this status.
 *   - `fireAt` — absolute deadline; the queue job carries the matching
 *     `startDelay`, and the sweeper catches expired rows whose job was
 *     lost.
 *   - `payloadSnapshot` / `actorSnapshot` — the firing event's payload +
 *     actor, replayed into the run when the dwell fires.
 *
 * Unique on `(automationId, triggerId, contextKey)` so a re-fire keeps
 * the armed row rather than stacking duplicate timers.
 */
export const automationDwellTimers = pgTable(
  "automation_dwell_timers",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    automationId: text("automation_id")
      .notNull()
      .references(() => automations.id, { onDelete: "cascade" }),
    /** Operator-assigned or derived trigger id this dwell belongs to. */
    triggerId: text("trigger_id").notNull(),
    /** Fully qualified event id that armed the dwell. */
    eventId: text("event_id").notNull(),
    /** Durable context key (typically the systemId). Nullable. */
    contextKey: text("context_key"),
    /**
     * Status the system was in when the dwell armed. For a trigger that does
     * not say itself when its state still holds (`stillHolds`), the expiry
     * re-confirm fires the run only if the system is still in this
     * status. Null when no live status was resolvable at arm time
     * (re-confirm then proceeds without a status gate).
     */
    armedStatus: text("armed_status"),
    /** Version of the trigger's payload schema `payloadSnapshot` was written at (1 before versioning). */
    payloadVersion: integer("payload_version").notNull().default(1),
    /** Firing event payload, replayed into the run on fire. */
    payloadSnapshot: jsonb("payload_snapshot")
      .notNull()
      .$type<Record<string, unknown>>(),
    /** Firing event actor, replayed into the run on fire. */
    actorSnapshot: jsonb("actor_snapshot")
      .notNull()
      .$type<Record<string, unknown>>(),
    /** Absolute deadline (now + for). */
    fireAt: timestamp("fire_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    /**
     * Addressable for re-arm + cancellation. Postgres treats NULLs as
     * distinct in a unique index, so the rare null-context-key dwell
     * cannot rely on ON CONFLICT to de-dupe; the store handles that case
     * with an explicit find-then-update (see dwell-store.ts). Non-null
     * keys (the common systemId case) de-dupe via this index.
     */
    keyUnique: uniqueIndex("automation_dwell_timers_key_unique").on(
      t.automationId,
      t.triggerId,
      t.contextKey,
    ),
    /** Powers the sweeper's expired-dwell scan. */
    fireAtIdx: index("automation_dwell_timers_fire_at_idx").on(t.fireAt),
    /** Powers the cancellation when the entity a dwell is about changes. */
    contextIdx: index("automation_dwell_timers_context_idx").on(t.contextKey),
    /** Powers cleanup of dwells for a deleted/disabled automation. */
    automationIdx: index("automation_dwell_timers_automation_idx").on(
      t.automationId,
    ),
  }),
);

/**
 * Windowed-count / rate trigger occurrence log.
 *
 * Backs a trigger's `window: { count, minutes, refire }` gate. One row is
 * appended per QUALIFYING occurrence (the structured config gate + the
 * operator's `filter` have already passed) on the single pod that claimed
 * the emission from the work queue, then the engine counts rows within the
 * trailing window to decide whether to fire.
 *
 * Append-log (not a rolling counter) because a SLIDING window is "count rows
 * newer than now - M": a counter has no per-occurrence timestamps to age out
 * and so can only tumble, not slide. This mirrors the former healthcheck
 * `health_check_unhealthy_transitions` shape, relocated into the engine so
 * any trigger can use it (generic mechanism).
 *
 * State-and-scale: the row is durable Postgres; the COUNT read is pure SQL,
 * so every pod computes the same answer. An event that is delivered twice is
 * inserted once (`dispatch_key`), so there is no double-count. Pruned by the
 * stalled-sweeper (rows older than the 24h schema cap are dead). The FK
 * cascade is the entire delete-lifecycle (exactly like `automation_dwell_timers`).
 */
export const automationWindowEvents = pgTable(
  "automation_window_events",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    automationId: text("automation_id")
      .notNull()
      .references(() => automations.id, { onDelete: "cascade" }),
    /** Operator-assigned or derived trigger id this window belongs to. */
    triggerId: text("trigger_id").notNull(),
    /** Fully qualified base event id whose occurrences are being counted. */
    eventId: text("event_id").notNull(),
    /** Durable context key (typically the systemId). Nullable. */
    contextKey: text("context_key"),
    /**
     * The delivery this occurrence came with: one that is delivered again counts
     * once. Null when the source has no delivery id.
     */
    dispatchKey: text("dispatch_key"),
    /** When the qualifying occurrence happened. */
    occurredAt: timestamp("occurred_at").defaultNow().notNull(),
  },
  (t) => ({
    /**
     * Powers the in-window COUNT(*): rows for one
     * `(automationId, triggerId, contextKey)` whose `occurredAt` is within the
     * trailing window. `occurredAt` is the trailing-range column.
     */
    countIdx: index("automation_window_events_count_idx").on(
      t.automationId,
      t.triggerId,
      t.contextKey,
      t.occurredAt,
    ),
    dispatchKeyUnique: uniqueIndex(
      "automation_window_events_dispatch_key_unique",
    ).on(t.automationId, t.dispatchKey),
    /** Powers the sweeper's TTL prune scan (delete rows older than the cap). */
    pruneIdx: index("automation_window_events_prune_idx").on(t.occurredAt),
  }),
);

/**
 * Subscription-migration failures.
 *
 * Surfaces every webhook_subscription row the one-time migration
 * couldn't convert into an automation. Operators see them via the
 * `listMigrationFailures` RPC + acknowledge them once the source
 * subscription is recreated as an automation. Acknowledged rows are
 * dropped so the queue is self-cleaning.
 *
 * The table is empty under normal operation — its presence costs
 * nothing on greenfield installs.
 */
export const automationMigrationFailures = pgTable(
  "automation_migration_failures",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    /** Source `webhook_subscriptions.id`. */
    subscriptionId: text("subscription_id").notNull().unique(),
    /** Subscription `name`, captured for the admin UI. */
    subscriptionName: text("subscription_name").notNull(),
    /** Source `providerId` (e.g. `integration-teams.teams`). */
    providerId: text("provider_id").notNull(),
    /** Source `eventId` the subscription was bound to. */
    eventId: text("event_id").notNull(),
    /** Short reason (a code or one-line summary). */
    reason: text("reason").notNull(),
    /** Detailed error message captured at migration time. */
    detail: text("detail"),
    /** Original `providerConfig` JSON for postmortem / manual rebuild. */
    providerConfig: jsonb("provider_config")
      .notNull()
      .$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
);

/**
 * Generic transition log — generalizes Phase 13's
 * `health_check_state_transitions` to ANY entity field. One row is
 * appended per changed tracked field on a real diff; powers
 * `inStateSince` / `inStateForMs` / `transitionCount` for arbitrary
 * entities.
 */
export const entityTransitions = pgTable(
  "entity_transitions",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    kind: text("kind").notNull(),
    entityId: text("entity_id").notNull(),
    field: text("field").notNull(),
    fromValue: text("from_value"),
    toValue: text("to_value").notNull(),
    /** The kind's `stateVersion` the transition was written at (1 before versioning). */
    stateVersion: integer("state_version").notNull().default(1),
    transitionedAt: timestamp("transitioned_at").defaultNow().notNull(),
  },
  (t) => ({
    // Generalizes health_check_state_transitions lookup idx
    // (healthcheck schema.ts:176): "most recent transition into status X".
    lookupIdx: index("entity_transitions_lookup_idx").on(
      t.kind,
      t.entityId,
      t.field,
      t.transitionedAt,
    ),
  }),
);

/**
 * Wake-index — the reactive `wait_until` dependency set (reactive
 * automation engine §8.1). A suspended `wait_until` extracts the
 * `state.*` refs its condition reads and inserts one row here per ref,
 * all pointing at the owning `automation_wait_locks` row (`kind = "until"`).
 *
 * Rather than overloading the single `(eventId, contextKey)` columns on
 * `automation_wait_locks`, this child table lets one wait depend on a SET
 * of refs across any kinds. Stage-1 routing answers "which waits depend on
 * this just-changed `kind:id` ref?" with an indexed intersection join (§8.2).
 *
 * `ref` is `${kind}:${id}` (e.g. "incident:abc", "health:sys-1"), or the
 * kind-level wildcard `${kind}:*` when extraction couldn't resolve a
 * concrete id (§8.3 — the wait then wakes on ANY change of that kind and
 * re-evaluates). The `(waitLockId, ref)` pair is uniquely indexed so a
 * concurrent arm race can't double-insert the same dependency (§14.4 #3).
 */
export const automationWakeIndex = pgTable(
  "automation_wake_index",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    waitLockId: text("wait_lock_id")
      .notNull()
      .references(() => automationWaitLocks.id, { onDelete: "cascade" }),
    /** The dependency ref: `${kind}:${id}` or the kind wildcard `${kind}:*`. */
    ref: text("ref").notNull(),
  },
  (t) => ({
    /** Stage-1 lookup: "which waits depend on this just-changed ref?" */
    refIdx: index("automation_wake_index_ref_idx").on(t.ref),
    /** Cascade-friendly per-lock lookups + the arm-race uniqueness guard. */
    lockIdx: index("automation_wake_index_lock_idx").on(t.waitLockId),
    /** A wait depends on each distinct ref at most once (ON CONFLICT arm). */
    lockRefUnique: uniqueIndex("automation_wake_index_lock_ref_unique").on(
      t.waitLockId,
      t.ref,
    ),
  }),
);

/**
 * Latches for outcome triggers with `behavior: first | all`.
 *
 * An aggregate outcome trigger fires when the condition over its target
 * becomes met ("the first member holds" / "every member holds"), not on every
 * member change. The latch row records that it already fired for the current
 * "met" period: the gate fires iff the aggregate is met AND its
 * `INSERT ... ON CONFLICT DO NOTHING` inserted the row; once the aggregate is
 * no longer met the row is deleted, which re-arms the trigger. The evaluation
 * and the settle run under `pg_advisory_xact_lock(automation, trigger)`, so two
 * concurrent member changes fire exactly once.
 *
 * `fingerprint` hashes the trigger's event, target, behavior and config. A
 * latch whose fingerprint no longer matches the stored definition (the
 * trigger was edited, e.g. through GitOps) is stale and treated as absent.
 * The FK cascade removes latches with their automation; the latch-cleanup
 * store decorator removes them on update / disable, and the stalled sweeper
 * is the backstop for writes that bypass the store.
 *
 * State-and-scale: durable Postgres, read and written only under the advisory
 * lock, so every pod sees the same latch.
 */
export const automationTargetLatches = pgTable(
  "automation_target_latches",
  {
    automationId: text("automation_id")
      .notNull()
      .references(() => automations.id, { onDelete: "cascade" }),
    /** Operator-assigned or derived trigger id the latch belongs to. */
    triggerId: text("trigger_id").notNull(),
    /** Hash of the trigger's event, target, behavior and config. */
    fingerprint: text("fingerprint").notNull(),
    /** The delivery that set the latch; delivered again, it may still fire. */
    dispatchKey: text("dispatch_key"),
    /** When the aggregate became met and the trigger fired. */
    latchedAt: timestamp("latched_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.automationId, t.triggerId] }),
  }),
);

/**
 * Webhook subscriptions of older releases that were converted to an automation
 * once. The automation itself is no record of that: it can be deleted, and must
 * then not come back on the next start.
 */
/**
 * Permissions that stored automations need since a release made their steps ask
 * for one. The migration that added the requirement fills this once; a startup
 * step grants them to the service accounts and deletes the rows.
 */
export const automationPendingRuleGrants = pgTable(
  "automation_pending_rule_grants",
  {
    applicationId: text("application_id").notNull(),
    accessRuleId: text("access_rule_id").notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.applicationId, t.accessRuleId] }),
  }),
);

export const automationConvertedSubscriptions = pgTable(
  "automation_converted_subscriptions",
  {
    subscriptionId: text("subscription_id").primaryKey(),
    convertedAt: timestamp("converted_at").defaultNow().notNull(),
  },
);
