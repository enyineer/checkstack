import type { EntityChanged } from "@checkstack/automation-common";

/** Payload delivered to an `onEntityChanged` handler (the validated change). */
export type EntityChangedDelivery = EntityChanged;

/** Handler invoked for each matching entity change. */
export type EntityChangedHandler = (
  change: EntityChangedDelivery,
) => Promise<void> | void;

export interface OnEntityChangedInput {
  /** Entity kind to subscribe to (e.g. `"health"`, `"incident"`). */
  kind: string;
  /** Called for every change of `kind`. */
  handler: EntityChangedHandler;
  /**
   * Delivery semantics. Defaults to `"broadcast"` (every instance). Use
   * `"work-queue"` for exactly-once-per-cluster work; a `workerGroup` is
   * then required so distinct subscribers don't compete for one claim.
   */
  delivery?:
    | { mode?: "broadcast" }
    | { mode: "work-queue"; workerGroup: string; maxRetries?: number };
}

/** Unsubscribe handle. Idempotent. */
export type EntityChangedUnsubscribe = () => Promise<void>;

/**
 * The public surface registered on the entity extension point. Callable
 * from another plugin's `register`/`init`; the underlying hook subscription
 * is wired when automation-backend reaches `afterPluginsReady`.
 */
export type OnEntityChanged = (
  input: OnEntityChangedInput,
) => EntityChangedUnsubscribe;
