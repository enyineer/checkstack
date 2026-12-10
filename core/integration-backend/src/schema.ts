import {
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/**
 * Legacy webhook subscriptions table.
 *
 * Kept in the schema (and DB) so the one-time data migration in
 * `@checkstack/automation-backend` can read existing rows and convert
 * them to automations. Once Automation Platform consumers have all
 * been migrated and at least one release has shipped without
 * regressions, a follow-up PR will drop this table along with the
 * schema entry.
 *
 * The `delivery_logs` table is retained in the database for the same
 * reason (it is modelled below only so the schema stays in step with the
 * migrations: `generate` must find nothing to do). Nothing in the platform
 * reads or writes it; the follow-up that drops the webhook tables drops it
 * with a NEW migration.
 */
export const webhookSubscriptions = pgTable("webhook_subscriptions", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  description: text("description"),
  providerId: text("provider_id").notNull(),
  providerConfig: jsonb("provider_config")
    .notNull()
    .$type<Record<string, unknown>>(),
  eventId: text("event_id").notNull(),
  systemFilter: text("system_filter").array(),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * Legacy webhook delivery log: retained only until the legacy webhook tables
 * are dropped (see {@link webhookSubscriptions}). Not read or written by any
 * code; declared so the schema mirrors the migrated database.
 */
export const deliveryLogs = pgTable("delivery_logs", {
  id: text("id").primaryKey(),
  subscriptionId: text("subscription_id")
    .notNull()
    .references(() => webhookSubscriptions.id, { onDelete: "cascade" }),
  eventType: text("event_type").notNull(),
  eventPayload: jsonb("event_payload").notNull().$type<Record<string, unknown>>(),
  status: text("status").notNull(),
  attempts: integer("attempts").notNull().default(0),
  lastAttemptAt: timestamp("last_attempt_at"),
  nextRetryAt: timestamp("next_retry_at"),
  externalId: text("external_id"),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
