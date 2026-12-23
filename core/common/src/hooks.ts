import type { z } from "zod";
import { declaredId, type DeclaringPlugin } from "./qualified-id";

/**
 * A hook: a typed, named event plugins emit and subscribe to.
 *
 * A hook is DATA, not behaviour: its id and the zod schema of its payload. The
 * same object is imported by the emitting plugin, by every subscriber and, when
 * it lives in a `*-common` package, by frontends that only need the payload
 * shape (an event picker, a docs page). Emitting and subscribing is done through
 * the backend (`emitHook`, `onHook`); this package only declares.
 *
 * The id is PERSISTED: queued deliveries, consumer groups and integration event
 * ids derive from it. Renaming one strands queued work, so a deliberate rename
 * needs a migration of the queue state.
 */
export interface Hook<T = unknown> {
  /**
   * Globally unique hook id: `<pluginId>.<noun>.<event>` (core hooks
   * `core.<noun>.<event>`). Lowercase; dots between the three segments, hyphens
   * inside a segment; the event is past tense (`created`, `check-failed`).
   * `scripts/hook-contract.test.ts` enforces the shape.
   */
  readonly id: string;
  /**
   * The payload schema: the contract between emitter and subscribers, and what
   * integration events and automation triggers reuse to describe the payload.
   */
  readonly payload: z.ZodType<T>;
  /**
   * When true, a failure to deliver the event (queue unavailable, ...) is
   * logged and swallowed by the event bus instead of being thrown at the
   * emitter. Set it for liveness signals whose emitter has already committed
   * its own work and whose consumers self-heal on the next event, so no call
   * site needs its own try/catch. Defaults to false.
   */
  readonly bestEffort: boolean;
  /**
   * Payload schema version. Queued deliveries are persisted, so a payload shape
   * change that is not backward compatible must bump this (and keep the old
   * shape readable, or drain the queue first). Defaults to 1.
   */
  readonly version: number;
  /** One sentence for the docs and the integration/automation event pickers. */
  readonly description?: string;
  /**
   * Retired ids of this hook. The id names the delivery queue, so renaming a
   * hook would strand deliveries queued under the old id; the event bus keeps
   * draining these queues into the same consumer groups.
   */
  readonly legacyIds?: readonly string[];
  /**
   * The name of the delivery queue (and the durable consumer-group suffix
   * derived from it). It is PINNED to the hook's ORIGINAL id: the first entry
   * of `legacyIds` (oldest first) when the hook was renamed, else its id. A
   * rename therefore never moves the queue, so deliveries enqueued before an
   * upgrade, and old pods still running during a rolling deploy, keep working.
   * Derived by `defineHook`; never set by hand.
   */
  readonly queueId: string;
  /**
   * True for a hook whose emission must be ATOMIC with the write that causes
   * it (a transactional outbox). `emit` records the event in the platform's
   * `hook_outbox` table (inside the caller's transaction when it passes `tx`)
   * and a relay hands it to the bus with at-least-once retry, once per
   * cluster. So an emitter never throws after its write committed, a bus
   * outage never loses the event, and a rolled-back write emits nothing.
   * Delivery to listeners is therefore asynchronous and at least once.
   * Defaults to false.
   */
  readonly outbox: boolean;
  /**
   * True for plumbing between two parts of ONE plugin (a realtime-signal
   * bridge, a reconcile request): not a plugin-facing contract, so it is left
   * out of the public hook reference and may live in the owning `*-backend`
   * package. Defaults to false; a public hook lives in its owner's
   * `*-common` or `*-backend-api` package.
   */
  readonly internal: boolean;
}

/**
 * A payload schema whose OUTPUT is a valid INPUT. An event is emitted as the
 * output type and parsed again when it is delivered, so a schema that turns one
 * type into another (`z.string().transform(Number)`) would reject every event.
 * Defaults, bounds, refinements and `z.coerce.date()` are fine.
 */
export type ReparsablePayload<S extends z.ZodType> =
  z.output<S> extends z.input<S>
    ? S
    : S & {
        "A hook payload is parsed again on delivery: use a schema whose output is also a valid input": never;
      };

export interface DefineHookInput<S extends z.ZodType> {
  /** The plugin that announces the event (its `pluginMetadata`). */
  plugin: DeclaringPlugin;
  /** The local id, `<noun>.<past-tense verb>`; the hook id is `<pluginId>.<id>`. */
  id: string;
  payload: ReparsablePayload<S>;
  /** See {@link Hook.bestEffort}. */
  bestEffort?: boolean;
  /** See {@link Hook.version}. */
  version?: number;
  /** See {@link Hook.description}. */
  description?: string;
  /** See {@link Hook.legacyIds}. FULL retired ids (they may name an older plugin id), OLDEST FIRST. */
  legacyIds?: readonly string[];
  /** See {@link Hook.internal}. */
  internal?: boolean;
  /** See {@link Hook.outbox}. */
  outbox?: boolean;
}

/**
 * Declare a hook.
 *
 * @example
 * ```ts
 * export const incidentResolvedHook = defineHook({
 *   plugin: pluginMetadata,
 *   id: "incident.resolved", // -> "incident.incident.resolved"
 *   description: "An incident was resolved.",
 *   payload: z.object({ incidentId: z.string() }),
 * });
 * // emit:      await emitHook(incidentResolvedHook, { incidentId });
 * // subscribe: onHook(incidentResolvedHook, async ({ incidentId }) => { ... });
 * ```
 */
export function defineHook<S extends z.ZodType>({
  plugin,
  id: localId,
  payload,
  bestEffort = false,
  version = 1,
  description,
  legacyIds,
  internal = false,
  outbox = false,
}: DefineHookInput<S>): Hook<z.output<S>> {
  const id = declaredId({ plugin, id: localId, what: "defineHook" });
  return {
    id,
    payload: payload as unknown as z.ZodType<z.output<S>>,
    bestEffort,
    version,
    internal,
    outbox,
    queueId: legacyIds?.[0] ?? id,
    ...(description === undefined ? {} : { description }),
    ...(legacyIds === undefined ? {} : { legacyIds }),
  };
}
