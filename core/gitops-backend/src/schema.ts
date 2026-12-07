import {
  pgTable,
  pgEnum,
  text,
  timestamp,
  integer,
  index,
} from "drizzle-orm/pg-core";

/** Enum for GitOps provider types. */
export const providerTypeEnum = pgEnum("provider_type", ["github", "gitlab"]);

/** Enum for deletion policy when descriptors disappear from git. */
export const deletionPolicyEnum = pgEnum("deletion_policy", [
  "orphan",
  "auto",
]);

/** Enum for provenance sync status. */
export const provenanceStatusEnum = pgEnum("provenance_status", [
  "synced",
  "error",
  "orphaned",
]);

/** GitOps provider configurations (GitHub, GitLab, etc.) */
export const providers = pgTable("providers", {
  id: text("id").primaryKey(),
  type: providerTypeEnum("type").notNull(),
  target: text("target").notNull(), // "my-org" or "my-org/my-repo"
  pathPattern: text("path_pattern").notNull(), // e.g., ".checkstack/**/*.yaml"
  /** Encrypted auth token (DynamicForm secret field). */
  authToken: text("auth_token"),
  /** Custom API base URL for enterprise/on-prem installations (e.g., "https://github.example.com/api/v3"). */
  baseUrl: text("base_url"),
  /** Sync interval in seconds. */
  syncInterval: integer("sync_interval").notNull().default(300),
  deletionPolicy: deletionPolicyEnum("deletion_policy")
    .notNull()
    .default("orphan"),
  lastSyncAt: timestamp("last_sync_at"),
  lastSyncError: text("last_sync_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/** Provenance tracking for GitOps-managed entities. */
export const provenance = pgTable("provenance", {
  id: text("id").primaryKey(),
  apiVersion: text("api_version").notNull(),
  kind: text("kind").notNull(),
  entityName: text("entity_name").notNull(),
  /** Plugin-specific entity ID (e.g., catalog system UUID). Set by the reconciler engine. */
  entityId: text("entity_id").notNull(),
  providerId: text("provider_id")
    .notNull()
    .references(() => providers.id, { onDelete: "cascade" }),
  repository: text("repository").notNull(),
  filePath: text("file_path").notNull(),
  lastSyncHash: text("last_sync_hash").notNull(),
  /** Secret names referenced via ${{ secrets.NAME }} in this entity's spec. */
  secretRefs: text("secret_refs").array().default([]),
  status: provenanceStatusEnum("status").notNull().default("synced"),
  errorMessage: text("error_message"),
  /** Warnings about unresolved secret templates in non-secret fields. */
  warnings: text("warnings").array().default([]),
  lastSyncedAt: timestamp("last_synced_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/**
 * Sync history of GitOps-managed entities (append-only, bounded per entity -
 * see `provenance-event.logic.ts`). One row per content change, failed
 * reconcile or deletion; never for a no-op resync of the same hash.
 */
export const provenanceEvents = pgTable(
  "provenance_events",
  {
    id: text("id").primaryKey(),
    /** The provenance row at write time; null once that row is deleted. */
    provenanceId: text("provenance_id").references(() => provenance.id, {
      onDelete: "set null",
    }),
    kind: text("kind").notNull(),
    entityId: text("entity_id").notNull(),
    entityName: text("entity_name").notNull(),
    providerId: text("provider_id").notNull(),
    repository: text("repository").notNull(),
    filePath: text("file_path").notNull(),
    at: timestamp("at").defaultNow().notNull(),
    hash: text("hash").notNull(),
    previousHash: text("previous_hash"),
    /** "created" | "updated" | "failed" | "deleted" */
    outcome: text("outcome").notNull(),
    errorMessage: text("error_message"),
  },
  (t) => ({
    entityAtIdx: index("provenance_events_entity_at_idx").on(
      t.kind,
      t.entityId,
      t.at.desc(),
    ),
  }),
);

/** Secret store for ${{ secrets.NAME }} template values in YAML descriptors. */
export const secrets = pgTable("secrets", {
  id: text("id").primaryKey(),
  /** Unique name referenced via ${{ secrets.NAME }} in descriptors. */
  name: text("name").notNull().unique(),
  /** AES-256-GCM encrypted value (format: iv:authTag:ciphertext). */
  encryptedValue: text("encrypted_value").notNull(),
  description: text("description"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
