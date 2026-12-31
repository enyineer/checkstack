import {
  bigint,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/**
 * The platform's index of every stored object. The adapter holds the bytes;
 * this table is the single source of truth for WHICH adapter holds them, so a
 * move between adapters flips one row after a verified copy and reads are
 * correct at every moment of it. One row per `(namespace, sha256)`.
 */
export const storageObject = pgTable(
  "storage_object",
  {
    namespace: text("namespace").notNull(),
    sha256: text("sha256").notNull(),
    size: bigint("size", { mode: "number" }).notNull(),
    contentType: text("content_type").notNull(),
    /** The adapter that currently holds the bytes. */
    adapterId: text("adapter_id").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    /**
     * When the object was last stored or confirmed for reuse; the clean-up's
     * grace period starts here. NULL = not since it was created.
     */
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.namespace, t.sha256] }),
    adapterIdx: index("storage_object_adapter_idx").on(t.adapterId),
    createdIdx: index("storage_object_namespace_created_idx").on(
      t.namespace,
      t.createdAt,
    ),
  }),
);

/** Progress of moving one size class's objects onto its active adapter. One row per class. */
export const storageMove = pgTable("storage_move", {
  sizeClass: text("size_class").primaryKey(),
  /** "idle" | "running" | "completed" | "error" */
  status: text("status").notNull().default("idle"),
  target: text("target"),
  total: integer("total").notNull().default(0),
  moved: integer("moved").notNull().default(0),
  bytesMoved: bigint("bytes_moved", { mode: "number" }).notNull().default(0),
  /** Objects the current run skipped because their adapter lost them. */
  missing: integer("missing").notNull().default(0),
  /** The first of them, as `<namespace>/<sha256>`. */
  missingObjects: jsonb("missing_objects").$type<string[]>().notNull().default([]),
  error: text("error"),
  startedAt: timestamp("started_at"),
  finishedAt: timestamp("finished_at"),
  /** Bumped on every step: a running move that stops bumping it crashed and is resumed. */
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/** What the last clean-up of a namespace did (for the Storage page; never gates safety). */
export const storageGcState = pgTable("storage_gc_state", {
  namespace: text("namespace").primaryKey(),
  lastRunAt: timestamp("last_run_at"),
  lastDeleted: integer("last_deleted").notNull().default(0),
  lastBytesReclaimed: bigint("last_bytes_reclaimed", { mode: "number" })
    .notNull()
    .default(0),
  totalBytesReclaimed: bigint("total_bytes_reclaimed", { mode: "number" })
    .notNull()
    .default(0),
});

/**
 * Each running pod reports which of its peers' markers it can see in a shared
 * location (a local folder). One row per `(pod, adapter)`; a row that is not
 * refreshed is a pod that left.
 */
export const storagePodReport = pgTable(
  "storage_pod_report",
  {
    podId: text("pod_id").notNull(),
    adapterId: text("adapter_id").notNull(),
    lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
    /** Pod ids whose fresh marker this pod found in the shared location. */
    seesPodIds: jsonb("sees_pod_ids").$type<string[]>().notNull().default([]),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.podId, t.adapterId] }),
  }),
);
