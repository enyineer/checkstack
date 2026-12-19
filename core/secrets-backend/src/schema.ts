import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Checkstack's per-secret policy and rotation record, keyed by secret NAME.
 *
 * Backend-independent on purpose: the value lives in whichever backend is
 * active (local table or Vault), but the rotation policy and Checkstack's own
 * `rotated_at` record live here, in shared Postgres, so every pod reports the
 * same rotation state. For read-through backends (Vault) `rotated_at` is the
 * only rotation signal: it is stamped when an operator records a rotation.
 *
 * The OWNER team is NOT stored here: ownership is the canonical team grant
 * (`secrets.secret:<name>` owner tuple in the auth relation store), so there
 * is exactly one writer of that value.
 */
export const secretPolicy = pgTable("secret_policy", {
  /** Secret name (unique, immutable; the `${{ secrets.NAME }}` key). */
  name: text("name").primaryKey(),
  /** Rotation interval in days; null = no rotation policy. */
  rotateEveryDays: integer("rotate_every_days"),
  /** Checkstack's own record of the last rotation (create/rotate/mark). */
  rotatedAt: timestamp("rotated_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});
