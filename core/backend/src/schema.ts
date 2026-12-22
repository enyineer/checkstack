import {
  pgTable,
  text,
  boolean,
  json,
  serial,
  timestamp,
  jsonb,
  primaryKey,
  uuid,
  integer,
  index,
  uniqueIndex,
  bigserial,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { PluginSource } from "@checkstack/common";

// --- Plugin System Schema ---
export const plugins = pgTable("plugins", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  path: text("path").notNull(),
  isUninstallable: boolean("is_uninstallable").default(false).notNull(),
  config: json("config").default({}),
  enabled: boolean("enabled").default(true).notNull(),
  type: text("type").default("backend").notNull(),
  // ── Runtime plugin system additions ────────────────────────────────────────
  /** Installed version (matches package.json `version`). Empty string for
   *  legacy rows that predate the runtime install system. */
  version: text("version").default("").notNull(),
  /** Full validated `InstallPackageMetadata` snapshot taken at install time. */
  metadata: jsonb("metadata").default({}).notNull(),
  /** The `PluginSource` used to install this plugin (NULL for monorepo-local). */
  source: jsonb("source").$type<PluginSource>(),
  /** Groups sibling rows installed together as one bundle. */
  bundleId: uuid("bundle_id"),
  /** True on the primary row of a bundle (the row that declared the bundle). */
  isPrimary: boolean("is_primary").default(false).notNull(),
  /**
   * Canonical SHA-256 (lower-case hex) of the installed artifact's tarball
   * bytes, pinned at install time. NULL for monorepo-local plugins and for
   * legacy rows installed before integrity pinning existed — a NULL means
   * "not yet pinned" and is backfilled (not failed) on the next reload.
   * On reload, a non-NULL value is re-verified against the artifact bytes
   * and a mismatch fails the load (tamper detection).
   */
  installedDigest: text("installed_digest"),
  /**
   * The `pluginId` of the package's `BackendPlugin` (`metadata.pluginId`, the
   * id every in-process registry, the Postgres schema `plugin_<id>`, the
   * `plugin_configs` rows and the `<id>.*` access rules are keyed by), which
   * differs from `name` (the npm package name). Written by every pod when it
   * loads the backend part, so uninstall can tear down and delete by the id the
   * plugin actually registered under. NULL for packages without a backend part
   * (`common`, `frontend`) and for rows not loaded yet.
   */
  metadataPluginId: text("metadata_plugin_id"),
  /**
   * The Postgres schema holding this package's data when it is NOT the usual
   * `plugin_<id>`: the platform moved it aside because a built-in plugin took
   * over the id. NULL otherwise.
   */
  dataSchema: text("data_schema"),
});

// --- Running instances ---
// Every backend process of this installation. A row is refreshed while the
// process lives; one that stops being refreshed is a process that is gone.
export const platformInstances = pgTable("platform_instances", {
  id: text("id").primaryKey(),
  /** Host name of the machine or container, to find it. */
  hostname: text("hostname").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// What each instance made of each installed plugin. An install is only as good
// as the instances that run it, and only they can say.
export const pluginInstanceStates = pgTable(
  "plugin_instance_states",
  {
    instanceId: text("instance_id")
      .notNull()
      .references(() => platformInstances.id, { onDelete: "cascade" }),
    pluginName: text("plugin_name").notNull(),
    /** "running" | "failed" */
    status: text("status").notNull(),
    /** The version this row is about: the one running, or the one that failed. */
    version: text("version").notNull(),
    /** Digest of that version's package, so a rebuilt one counts as another. */
    digest: text("digest"),
    /** The version still running after `version` failed to take over. */
    runningVersion: text("running_version"),
    /** Stable error code (`CSP...`), when the failure has one. */
    code: text("code"),
    error: text("error"),
    /** Problems that do not keep the plugin from running. */
    warnings: jsonb("warnings").$type<string[]>().default([]).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.instanceId, table.pluginName] }),
  }),
);

// --- JWT Key Store Schema ---
export const jwtKeys = pgTable("jwt_keys", {
  id: text("id").primaryKey(), // The "kid"
  publicKey: text("public_key").notNull(), // JWK JSON string
  privateKey: text("private_key").notNull(), // Encrypted JWK JSON string (or plain if env is secure)
  algorithm: text("algorithm").notNull(), // e.g. RS256
  createdAt: text("created_at").notNull(), // ISO string
  expiresAt: text("expires_at"), // ISO string, null if indefinite
  revokedAt: text("revoked_at"), // ISO string, null if valid
});

// --- Plugin Configs Schema ---
export const pluginConfigs = pgTable(
  "plugin_configs",
  {
    pluginId: text("plugin_id").notNull(),
    configId: text("config_id").notNull(),
    data: jsonb("data").notNull(), // Stores VersionedConfig with encrypted secrets
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.pluginId, table.configId] }),
  }),
);

// --- Renamed plugins whose old and new data both exist ---
/**
 * A plugin renamed through `previousPluginIds` keeps its data automatically.
 * One case cannot be decided by the platform: BOTH the old id and the new one
 * hold data (the plugin ran under its new id before it could adopt the old
 * data). Both stay untouched, the plugin runs on its current data, and an admin
 * picks one in the app. A row with `choice` null waits for that decision.
 */
export const pluginDataConflicts = pgTable(
  "plugin_data_conflicts",
  {
    pluginId: text("plugin_id").notNull(),
    previousPluginId: text("previous_plugin_id").notNull(),
    detectedAt: timestamp("detected_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** `current` or `previous`; null while nobody decided. */
    choice: text("choice"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.pluginId, table.previousPluginId] }),
  }),
);

// --- Plugin Artifact Store ---
// Tarball bytes for runtime-installed plugins. Shared across all instances
// so a freshly spun replica can recover plugins without re-fetching from
// the original source.
export const pluginArtifacts = pgTable(
  "plugin_artifacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pluginName: text("plugin_name").notNull(),
    version: text("version").notNull(),
    bundleId: uuid("bundle_id"),
    tarball: text("tarball").notNull(), // base64-encoded bytes (drizzle bytea handling is awkward; text is portable)
    contentHash: text("content_hash").notNull(), // sha256 hex
    sizeBytes: integer("size_bytes").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    pluginNameVersionIdx: uniqueIndex("plugin_artifacts_name_version_idx").on(
      table.pluginName,
      table.version,
    ),
    contentHashIdx: index("plugin_artifacts_content_hash_idx").on(
      table.contentHash,
    ),
  }),
);

// --- Plugin Install Events (audit + reviewable error log) ---
export const pluginInstallEvents = pgTable(
  "plugin_install_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pluginName: text("plugin_name"),
    bundleId: uuid("bundle_id"),
    /** "install" | "uninstall" */
    action: text("action").notNull(),
    /**
     * Phase within action:
     *   "validate" | "persist" | "broadcast" | "in-process-load" |
     *   "in-process-unload" | "destructive-cleanup" | "audit"
     */
    phase: text("phase").notNull(),
    /** "started" | "succeeded" | "failed" */
    status: text("status").notNull(),
    source: jsonb("source").$type<PluginSource>(),
    error: text("error"),
    instanceId: text("instance_id").notNull(),
    userId: text("user_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    pluginNameCreatedIdx: index("plugin_install_events_name_created_idx").on(
      table.pluginName,
      table.createdAt,
    ),
    statusCreatedIdx: index("plugin_install_events_status_created_idx").on(
      table.status,
      table.createdAt,
    ),
  }),
);

// --- Verification codes (`coreServices.verification`) ---
// One open challenge per (purpose, subject, user); issuing again replaces it.
// Only an HMAC of the code is stored, never the code.
export const verificationChallenges = pgTable(
  "verification_challenges",
  {
    id: uuid("id").primaryKey(),
    /** `<pluginId>.<what>`, e.g. `notification.chat-link`. */
    purpose: text("purpose").notNull(),
    /** What is being proven, e.g. `slack:U123`. */
    subject: text("subject").notNull(),
    /** The only user who may confirm. */
    userId: text("user_id").notNull(),
    codeHash: text("code_hash").notNull(),
    /** Non-secret display data for the confirm screen. */
    context: jsonb("context")
      .$type<Record<string, string>>()
      .default({})
      .notNull(),
    attempts: integer("attempts").default(0).notNull(),
    maxAttempts: integer("max_attempts").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    activeIdx: uniqueIndex("verification_challenges_active_idx").on(
      table.purpose,
      table.subject,
      table.userId,
    ),
    expiresIdx: index("verification_challenges_expires_idx").on(
      table.expiresAt,
    ),
  }),
);

// Fixed-window issue rate limits of verification codes (per user, per
// subject). One row per limit key; counted with an atomic upsert inside a
// transaction, so the limit holds exactly across pods.
export const verificationRateLimits = pgTable(
  "verification_rate_limits",
  {
    /** `issue:user:<id>` or `issue:subject:<purpose>:<subject>`. */
    key: text("key").primaryKey(),
    /** Issues counted in the current window. */
    count: integer("count").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  },
  (table) => ({
    windowStartIdx: index("verification_rate_limits_window_start_idx").on(
      table.windowStart,
    ),
  }),
);

// Audit trail of verification codes: who asked for, confirmed, mistyped or
// exhausted a code, for which purpose and subject. The code is never recorded.
export const verificationEvents = pgTable(
  "verification_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    challengeId: uuid("challenge_id"),
    purpose: text("purpose").notNull(),
    subject: text("subject").notNull(),
    userId: text("user_id").notNull(),
    /** issued | confirmed | wrong-code | locked | expired | not-yours | rate-limited */
    event: text("event").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    userCreatedIdx: index("verification_events_user_created_idx").on(
      table.userId,
      table.createdAt,
    ),
    createdIdx: index("verification_events_created_idx").on(table.createdAt),
  }),
);

/**
 * The platform's transactional hook outbox. An OUTBOX hook (`Hook.outbox`) is
 * recorded here by `EventBus.emit` (through the emitter's transaction when it
 * passes `tx`, so the event commits or rolls back with the write) and a relay
 * hands the rows to the queue with at-least-once retry. One table in `public`
 * for the whole platform: any plugin's transaction can insert into it.
 */
export const hookOutbox = pgTable(
  "hook_outbox",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    /** The hook's current id (what listeners subscribe to). */
    hookId: text("hook_id").notNull(),
    /** The hook's pinned queue name (`Hook.queueId`). */
    queueId: text("queue_id").notNull(),
    payload: jsonb("payload").notNull(),
    /** The event envelope metadata (the acting `actor`). */
    meta: jsonb("meta").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    /** Lease: a claimed row is invisible to other relays until it expires. */
    claimedUntil: timestamp("claimed_until"),
    attempts: integer("attempts").default(0).notNull(),
    dispatchedAt: timestamp("dispatched_at"),
    lastError: text("last_error"),
  },
  (t) => ({
    pending: index("hook_outbox_pending_idx")
      .on(t.id)
      .where(sql`dispatched_at IS NULL`),
  }),
);

/**
 * Jobs and events the platform did not run because they had waited too long
 * (`staleAfterSeconds`), counted per consumer for the queue page. Shared by all
 * pods; an entry is shown for a week.
 */
export const queueSkippedJobs = pgTable(
  "queue_skipped_jobs",
  {
    queue: text("queue").notNull(),
    consumerGroup: text("consumer_group").notNull(),
    count: integer("count").notNull(),
    /** When the oldest skipped job was due. */
    oldestDueAt: timestamp("oldest_due_at", { withTimezone: true }).notNull(),
    lastSkippedAt: timestamp("last_skipped_at", { withTimezone: true }).notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.queue, t.consumerGroup] }) }),
);
