import {
  bigint,
  customType,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/** `bytea` as a byte array (node-postgres reads and writes a Buffer natively). */
const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => "bytea",
  toDriver: (value) => Buffer.from(value),
  fromDriver: (value) => new Uint8Array(value),
});

/**
 * Objects of the SMALL size class, one row each. The adapter refuses anything
 * above {@link STORAGE_POSTGRES_MAX_OBJECT_BYTES} (25 MB): Postgres is the
 * wrong home for big files, so a large-class namespace never resolves to it.
 */
export const storagePostgresObject = pgTable(
  "storage_postgres_object",
  {
    namespace: text("namespace").notNull(),
    sha256: text("sha256").notNull(),
    size: bigint("size", { mode: "number" }).notNull(),
    contentType: text("content_type").notNull(),
    data: bytea("data").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.namespace, t.sha256] }),
  }),
);
