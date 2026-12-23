import type { StaleAfter, WorkOutcome } from "@checkstack/backend-api";
import type { EntityChanged } from "@checkstack/automation-common";

/** Payload delivered to an `onEntityChanged` handler (the validated change). */
export type EntityChangedDelivery = EntityChanged;

/** Handler invoked for each matching entity change. */
export type EntityChangedHandler = (
  change: EntityChangedDelivery,
) => Promise<WorkOutcome> | WorkOutcome;

export interface OnEntityChangedInput {
  /** Entity kind to subscribe to (e.g. `"health"`, `"incident"`). */
  kind: string;
  /** Called for every change of `kind`. */
  handler: EntityChangedHandler;
  /**
   * Which instances run the handler. Required, because the wrong one only shows
   * with several pods:
   *
   * - `"broadcast"`: every instance, not retried. For state of this process (a
   *   cache, a socket).
   * - `"work-queue"`: one instance per change, retried when the handler throws.
   *   For everything that writes to the database or calls out. The handler must
   *   be idempotent. The `workerGroup` keeps subscribers from competing for one
   *   claim.
   */
  delivery:
    | { mode: "broadcast" }
    | {
        mode: "work-queue";
        workerGroup: string;
        maxRetries?: number;
        /**
         * How old a change may be and still be handled. Required, because only
         * the handler knows: `OUTWARD_STALE_AFTER_SECONDS` when it tells somebody
         * or starts something, `"never"` when it cleans up or brings data in line.
         */
        staleAfterSeconds: StaleAfter;
      };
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
