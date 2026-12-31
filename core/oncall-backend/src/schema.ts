import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  boolean,
  bigserial,
} from "drizzle-orm/pg-core";
import type { AlertMinSeverity, Restriction } from "@checkstack/oncall-common";

/**
 * On-call schedules. A schedule is native (`oncall.native`; its layers below are the source of
 * truth) or belongs to an external provider (`provider_id`), in which case
 * `external_schedule_id` names the schedule there and `provider_config_ref`
 * the integration connection holding the credentials.
 *
 * The owning team is NOT a column: ownership is a relation tuple in the auth
 * plugin (create-mode `teamId`), like every other team-scopable resource.
 */
export const schedules = pgTable("schedules", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  timeZone: text("time_zone").notNull().default("UTC"),
  /**
   * Qualified id (`<pluginId>.<id>`) of the schedule provider. The default is
   * `NATIVE_SCHEDULE_PROVIDER_ID` from oncall-common as a literal: drizzle-kit
   * loads this file without the package's runtime exports, and `schema.test.ts`
   * pins the two together.
   */
  providerId: text("provider_id").notNull().default("oncall.native"),
  providerConfigRef: text("provider_config_ref"),
  externalScheduleId: text("external_schedule_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * Native rotation layers. `position` is the priority: 0 wins wherever it has
 * coverage. The rotation starts on `start_date` (local date) at `handoff_time`
 * (local time) in the schedule's time zone.
 */
export const scheduleLayers = pgTable(
  "schedule_layers",
  {
    id: text("id").primaryKey(),
    scheduleId: text("schedule_id")
      .notNull()
      .references(() => schedules.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    name: text("name").notNull(),
    startDate: text("start_date").notNull(),
    handoffTime: text("handoff_time").notNull(),
    rotationLength: integer("rotation_length").notNull().default(1),
    rotationUnit: text("rotation_unit").notNull().default("weeks"),
    /** Every participant is on call at once; nobody rotates. */
    simultaneous: boolean("simultaneous").notNull().default(false),
    restrictions: jsonb("restrictions")
      .$type<Restriction[]>()
      .notNull()
      .default([]),
  },
  (t) => ({
    scheduleIdx: index("schedule_layers_schedule_idx").on(
      t.scheduleId,
      t.position,
    ),
  }),
);

/** Ordered participants of a layer (a Checkstack user id each). */
export const layerParticipants = pgTable(
  "layer_participants",
  {
    layerId: text("layer_id")
      .notNull()
      .references(() => scheduleLayers.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    userId: text("user_id").notNull(),
  },
  (t) => ({
    layerPositionUnique: uniqueIndex("layer_participants_layer_position").on(
      t.layerId,
      t.position,
    ),
    // "Which schedules is this user on" and the deleted-user cleanup.
    userIdx: index("layer_participants_user_idx").on(t.userId),
  }),
);

/** One person on call for a period, over the rotation. */
export const scheduleOverrides = pgTable(
  "schedule_overrides",
  {
    id: text("id").primaryKey(),
    scheduleId: text("schedule_id")
      .notNull()
      .references(() => schedules.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    startsAt: timestamp("starts_at").notNull(),
    endsAt: timestamp("ends_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    scheduleWindowIdx: index("schedule_overrides_schedule_idx").on(
      t.scheduleId,
      t.endsAt,
    ),
    userIdx: index("schedule_overrides_user_idx").on(t.userId),
  }),
);

/** Ordered levels of an escalation policy are in `escalation_levels`. */
export const escalationPolicies = pgTable("escalation_policies", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  repeatCount: integer("repeat_count").notNull().default(0),
  /** Lowest problem severity that alerts by itself; "info" is every problem. */
  minSeverity: text("min_severity").$type<AlertMinSeverity>().notNull().default("info"),
  /** The problem kinds that alert by themselves; null is all kinds. */
  problemKindIds: jsonb("problem_kind_ids").$type<string[]>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const escalationLevels = pgTable(
  "escalation_levels",
  {
    id: text("id").primaryKey(),
    policyId: text("policy_id")
      .notNull()
      .references(() => escalationPolicies.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    timeoutMinutes: integer("timeout_minutes").notNull(),
    /** Voice call flow reference (a string; the voice platform owns flows). */
    callFlowId: text("call_flow_id"),
  },
  (t) => ({
    policyIdx: index("escalation_levels_policy_idx").on(t.policyId, t.position),
  }),
);

/** `kind` is "schedule" | "user" | "team"; `target_id` is that thing's id. */
export const escalationLevelTargets = pgTable(
  "escalation_level_targets",
  {
    id: text("id").primaryKey(),
    levelId: text("level_id")
      .notNull()
      .references(() => escalationLevels.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    targetId: text("target_id").notNull(),
  },
  (t) => ({
    levelIdx: index("escalation_level_targets_level_idx").on(t.levelId),
    // "Which levels use this schedule / user" (delete and cleanup).
    targetIdx: index("escalation_level_targets_target_idx").on(
      t.kind,
      t.targetId,
    ),
  }),
);

/**
 * A schedule (and optional escalation policy) attached to a system, a system
 * group or a team. One attachment per target. Deleting the schedule removes its
 * attachments; deleting a policy keeps them and clears `policy_id`.
 */
export const attachments = pgTable(
  "attachments",
  {
    id: text("id").primaryKey(),
    targetKind: text("target_kind").notNull(),
    targetId: text("target_id").notNull(),
    scheduleId: text("schedule_id")
      .notNull()
      .references(() => schedules.id, { onDelete: "cascade" }),
    policyId: text("policy_id").references(() => escalationPolicies.id, {
      onDelete: "set null",
    }),
    /**
     * NAME of a secret in the Secrets platform holding the external provider's
     * service key (for the alert hand-off). Never the key itself.
     */
    externalServiceSecret: text("external_service_secret"),
    /** Alert hand-off: the provider-specific priority the alert is raised with. */
    externalPriority: text("external_priority"),
    /** Alert hand-off: the provider-specific escalation target (policy, team) the alert is routed to. */
    externalEscalationTarget: text("external_escalation_target"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    targetUnique: uniqueIndex("attachments_target_unique").on(
      t.targetKind,
      t.targetId,
    ),
    scheduleIdx: index("attachments_schedule_idx").on(t.scheduleId),
    policyIdx: index("attachments_policy_idx").on(t.policyId),
  }),
);

export * from "./user-mapping-schema";

/** The place an alert was raised in another tool. Names the secret, never holds the key. */
export interface HandoffTarget {
  providerId: string;
  connectionId: string | null;
  secretName: string;
}

/**
 * A page: an alert raised for a system (by a problem, a person or an
 * automation) that walks an escalation policy until somebody acknowledges it.
 *
 * All state is here (horizontal scale): any pod may run an escalation step.
 * `dedupe_key` (`<system>:<problem or "-">`) with the partial unique index
 * keeps at most ONE active (open or acknowledged) page per system and problem.
 * `policy_id` and `schedule_id` are snapshots: deleting either keeps the page.
 */
export const pages = pgTable(
  "pages",
  {
    id: text("id").primaryKey(),
    systemId: text("system_id").notNull(),
    problemId: text("problem_id"),
    /**
     * Which time the problem started this page is about: a problem that comes
     * back gets a page again. Null for a page that was not raised by a problem.
     */
    problemEpisode: integer("problem_episode"),
    incidentId: text("incident_id"),
    dedupeKey: text("dedupe_key").notNull(),
    title: text("title").notNull(),
    severity: text("severity"),
    /** open | acknowledged | resolved | expired */
    status: text("status").notNull().default("open"),
    /** problem | manual | automation */
    source: text("source").notNull(),
    policyId: text("policy_id"),
    scheduleId: text("schedule_id"),
    currentLevel: integer("current_level").notNull().default(0),
    cycle: integer("cycle").notNull().default(0),
    /** When the open page escalates next (null once answered or closed). */
    nextEscalationAt: timestamp("next_escalation_at"),
    openedByUserId: text("opened_by_user_id"),
    openedAt: timestamp("opened_at").defaultNow().notNull(),
    acknowledgedAt: timestamp("acknowledged_at"),
    acknowledgedByUserId: text("acknowledged_by_user_id"),
    acknowledgedVia: text("acknowledged_via"),
    resolvedAt: timestamp("resolved_at"),
    expiredAt: timestamp("expired_at"),
    /** The alert the external provider opened for this page (hand-off), if any. */
    externalAlertId: text("external_alert_id"),
    /** Where that alert was raised, so it is closed there even when the attachment changed. */
    handoffTarget: jsonb("handoff_target").$type<HandoffTarget>(),
    /** Something is left to raise or close there, not before this time. Null: nothing. */
    handoffDueAt: timestamp("handoff_due_at"),
    handoffAttempts: integer("handoff_attempts").notNull().default(0),
    externalClosedAt: timestamp("external_closed_at"),
    /** The system is gone: the page is hidden and goes once other tools know it is over. */
    systemDeletedAt: timestamp("system_deleted_at"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    activeKey: uniqueIndex("pages_active_key_uq")
      .on(t.dedupeKey)
      .where(sql`status IN ('open', 'acknowledged')`),
    statusOpenedIdx: index("pages_status_opened_idx").on(t.status, t.openedAt),
    systemIdx: index("pages_system_idx").on(t.systemId, t.openedAt),
    problemIdx: index("pages_problem_idx").on(t.problemId),
    // One page per time a problem starts, also when two pods handle it at once.
    problemEpisodeUq: uniqueIndex("pages_problem_episode_uq")
      .on(t.dedupeKey, t.problemEpisode)
      .where(sql`problem_episode IS NOT NULL`),
    handoffDueIdx: index("pages_handoff_due_idx")
      .on(t.handoffDueAt)
      .where(sql`handoff_due_at IS NOT NULL`),
    systemDeletedIdx: index("pages_system_deleted_idx")
      .on(t.systemDeletedAt)
      .where(sql`system_deleted_at IS NOT NULL`),
    // The sweep: open pages whose escalation timer is overdue.
    dueIdx: index("pages_due_idx")
      .on(t.nextEscalationAt)
      .where(sql`status = 'open'`),
  }),
);

/** The timeline of a page: notified, delivered, escalated, acknowledged, ... */
/**
 * Written by two sides that do not wait for each other, so each merges its own
 * keys: the sender (`reached`, `awaiting`) and a failed phone call
 * (`callFailed`).
 */
export interface NotifiedDelivery {
  /** A channel outside the app surely delivered. */
  reached?: boolean;
  /** Channels whose outcome was not known when they took the message. */
  awaiting?: string[];
  /** The phone call failed for good, and nobody heard it. */
  callFailed?: boolean;
}

export const pageEvents = pgTable(
  "page_events",
  {
    id: text("id").primaryKey(),
    pageId: text("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    at: timestamp("at").defaultNow().notNull(),
    type: text("type").notNull(),
    level: integer("level"),
    cycle: integer("cycle"),
    userId: text("user_id"),
    channel: text("channel"),
    detail: text("detail"),
    /**
     * The platform notification this event belongs to: set on `notified` (the
     * notification the person received) and on the call outcomes (`declined`,
     * `call_ended`) that a phone call of that notification reported.
     */
    notificationId: text("notification_id"),
    /** On `notified` only: what is known about reaching this person. */
    delivery: jsonb("delivery").$type<NotifiedDelivery>(),
  },
  (t) => ({
    pageIdx: index("page_events_page_idx").on(t.pageId, t.at),
    // One event of a type per notification: a redelivered call outcome is a no-op.
    notificationTypeUq: uniqueIndex("page_events_notification_type_uq")
      .on(t.notificationId, t.type)
      .where(sql`notification_id IS NOT NULL`),
  }),
);

/**
 * Who was on call for a schedule at the last check: the baseline the
 * "on-call changed" detection compares against (compare-and-set, so one pod
 * emits each change once).
 */
export const scheduleOnCallState = pgTable("schedule_on_call_state", {
  scheduleId: text("schedule_id").primaryKey(),
  fingerprint: text("fingerprint").notNull(),
  userIds: jsonb("user_ids").$type<string[]>().notNull().default([]),
  checkedAt: timestamp("checked_at").defaultNow().notNull(),
});

// =============================================================================
// Paging sync (mirroring pages to an external incident system)
// =============================================================================

/**
 * Where pages are mirrored: a paging-sync provider (qualified id), the
 * integration connection holding its credentials and, optionally, the service
 * in the external system. Every page is mirrored to every enabled target.
 */
export const pagingSyncTargets = pgTable(
  "paging_sync_targets",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    /** Qualified id (`<pluginId>.<id>`) of the paging-sync provider. */
    providerId: text("provider_id").notNull(),
    connectionRef: text("connection_ref").notNull(),
    externalServiceId: text("external_service_id"),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    nameUnique: uniqueIndex("paging_sync_targets_name_unique").on(t.name),
  }),
);

/**
 * Where a page lives in the external system: written by the first successful
 * sync and read by every later event and by inbound callbacks. One per page
 * and target.
 */
export const pageExternalLinks = pgTable(
  "page_external_links",
  {
    id: text("id").primaryKey(),
    pageId: text("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    targetId: text("target_id")
      .notNull()
      .references(() => pagingSyncTargets.id, { onDelete: "cascade" }),
    /** Denormalized from the target: inbound callbacks find a link by provider and external id. */
    providerId: text("provider_id").notNull(),
    externalId: text("external_id").notNull(),
    externalUrl: text("external_url"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    pageTargetUnique: uniqueIndex("page_external_links_page_target").on(
      t.pageId,
      t.targetId,
    ),
    externalIdx: index("page_external_links_external_idx").on(
      t.providerId,
      t.externalId,
    ),
  }),
);

/**
 * The durable outbox of the page sync: one row per lifecycle event and target,
 * delivered IN ORDER per page and target by a queue job. `seq` orders the rows;
 * `lease_until` is the cluster-wide claim (two pods never deliver the same row
 * at once); `attempts` and `last_error` record retries. A row ends `delivered`,
 * `failed` (gave up; the page timeline says so) or `skipped` (target disabled).
 */
export const pageSyncOutbox = pgTable(
  "page_sync_outbox",
  {
    id: text("id").primaryKey(),
    seq: bigserial("seq", { mode: "number" }).notNull(),
    pageId: text("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    targetId: text("target_id")
      .notNull()
      .references(() => pagingSyncTargets.id, { onDelete: "cascade" }),
    /** opened | escalated | acknowledged | resolved | expired */
    type: text("type").notNull(),
    /** Event-time facts the page row cannot give later (level, who, via). */
    payload: jsonb("payload")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    /** pending | delivered | failed | skipped */
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    leaseUntil: timestamp("lease_until"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    deliveredAt: timestamp("delivered_at"),
  },
  (t) => ({
    queueIdx: index("page_sync_outbox_queue_idx").on(
      t.targetId,
      t.pageId,
      t.status,
      t.seq,
    ),
    // The sweep: pending rows nobody picked up.
    pendingIdx: index("page_sync_outbox_pending_idx")
      .on(t.createdAt)
      .where(sql`status = 'pending'`),
  }),
);
