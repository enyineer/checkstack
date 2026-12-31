import {
  pgTable,
  pgEnum,
  text,
  timestamp,
  integer,
  index,
  uniqueIndex,
  jsonb,
  boolean,
  primaryKey,
  customType,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { readProviderTypeId, storedProviderTypeId } from "./provider-type-id";

/** A provider type id: the qualified id in code, see `provider-type-id.ts`. */
const providerTypeId = customType<{ data: string; driverData: string }>({
  dataType: () => "text",
  fromDriver: readProviderTypeId,
  toDriver: storedProviderTypeId,
});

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
  /** Provider type id from the provider-type registry (qualified, e.g. `gitops-github.github`). */
  type: providerTypeId("type").notNull(),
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
  /**
   * Type-specific config beyond the shared columns (plan v2, decision 3): a
   * provider type may declare extra config fields (for example the Backstage
   * namespace/kind allow-list) that the shared columns cannot hold. A secret
   * field among them is stored encrypted. Existing providers and stored rows
   * migrate unchanged (`config` is null).
   */
  config: jsonb("config"),
  /**
   * Version of the type-specific `config` shape, as the provider type's
   * `config` declares it. A row older than the type's current version is
   * migrated on read.
   */
  configVersion: integer("config_version").notNull().default(1),
  lastSyncAt: timestamp("last_sync_at"),
  lastSyncError: text("last_sync_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/** Provenance tracking for GitOps-managed entities. */
export const provenance = pgTable("provenance", {
  id: text("id").primaryKey(),
  apiVersion: text("api_version").notNull(),
  /** Namespace of the kind (`checkstack.dev`); part of the object's identity. */
  namespace: text("namespace").notNull(),
  kind: text("kind").notNull(),
  entityName: text("entity_name").notNull(),
  /** The manifest's human title (`metadata.title`), when it has one. */
  entityTitle: text("entity_title"),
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
  /**
   * What each reference of this entity pointed at when it was last applied:
   * `<Kind>::<name>` to the object id (null when nothing was found). An
   * unchanged file is applied again when one of them points elsewhere, for
   * example after the referenced object was deleted and created again. Null on
   * a row written before this column existed.
   */
  resolvedRefs: jsonb("resolved_refs").$type<Record<string, string | null>>(),
  /**
   * The spec sections another plugin's extension applied the last time. An
   * unchanged file is applied again when the installed extensions no longer
   * match, so a section is applied once its plugin is installed. Null on a row
   * written before this column existed.
   */
  appliedSections: text("applied_sections").array(),
  status: provenanceStatusEnum("status").notNull().default("synced"),
  errorMessage: text("error_message"),
  /** Warnings about unresolved secret templates in non-secret fields. */
  warnings: text("warnings").array().default([]),
  /**
   * The manifest may still use the deprecated spelling: true only for an object
   * that existed when Checkstack was upgraded, until it syncs in the current
   * form (see `allowsDeprecatedSpelling`).
   */
  deprecatedSpellingAllowed: boolean("deprecated_spelling_allowed")
    .notNull()
    .default(false),
  lastSyncedAt: timestamp("last_synced_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  /**
   * Provenance is scoped by provider: each provider has at most one row per
   * (namespace, kind, name), its own view of that manifest (synced, error,
   * orphaned).
   */
  providerIdentityUnique: uniqueIndex("provenance_provider_identity_unique").on(
    t.providerId,
    t.namespace,
    t.kind,
    t.entityName,
  ),
  /**
   * One OWNER per (namespace, kind, name) across all providers: only one row may hold a
   * real object id. A second provider declaring the same name gets a
   * `pending-` placeholder row with a conflict error, never the object. A
   * `claimed-` row (a name claimed before its object is created) counts as
   * the owner too.
   */
  ownerIdentityUnique: uniqueIndex("provenance_owner_identity_unique")
    .on(t.namespace, t.kind, t.entityName)
    .where(sql`${t.entityId} NOT LIKE 'pending-%'`),
}));

/**
 * Objects GitOps created and no longer tracks, because their provider was
 * deleted or someone chose to keep them in Checkstack. When a file of the same
 * repository declares the same namespace, kind and name again, the sync continues with this
 * object instead of creating a second one.
 */
export const detachedObjects = pgTable(
  "detached_objects",
  {
    namespace: text("namespace").notNull(),
    kind: text("kind").notNull(),
    entityName: text("entity_name").notNull(),
    repository: text("repository").notNull(),
    entityId: text("entity_id").notNull(),
    /** Carried over from the provenance row, see there. */
    deprecatedSpellingAllowed: boolean("deprecated_spelling_allowed")
      .notNull()
      .default(false),
    detachedAt: timestamp("detached_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({
      columns: [t.namespace, t.kind, t.entityName, t.repository],
    }),
  }),
);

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
    namespace: text("namespace").notNull(),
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
