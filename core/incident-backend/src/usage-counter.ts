import type { UsageCounter } from "@checkstack/usage-reporting-backend-api";

/**
 * Handle for the opt-in usage reporting counter `incidents_opened` (incidents created). Set once in
 * `register()`; `current` stays undefined (a no-op) until then. It is wiring,
 * not state: the counts live in usage-reporting-backend's Postgres tables.
 */
export const incidentsOpenedCounter: { current: UsageCounter | undefined } = {
  current: undefined,
};
