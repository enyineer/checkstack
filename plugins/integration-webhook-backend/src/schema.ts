import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Delivery health per webhook endpoint (URL origin): how many deliveries in a
 * row failed, and what the last failure looked like. Shared, durable storage
 * so every pod counts the same streak: a failure on pod A and two on pod B are
 * three in a row. The counter is updated atomically in one statement.
 */
export const webhookEndpointHealth = pgTable("webhook_endpoint_health", {
  /** URL origin (scheme, host, port); never a path or query. */
  endpoint: text("endpoint").primaryKey(),
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  lastStatus: integer("last_status"),
  lastError: text("last_error"),
  lastAutomationId: text("last_automation_id"),
  lastRunId: text("last_run_id"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
