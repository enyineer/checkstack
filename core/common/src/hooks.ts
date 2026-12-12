import type { z } from "zod";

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
  /** Globally unique hook id, `<pluginId>.<what>.<happened>`. */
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
}

export interface DefineHookInput<S extends z.ZodType> {
  id: string;
  payload: S;
  /** See {@link Hook.bestEffort}. */
  bestEffort?: boolean;
}

/**
 * Declare a hook.
 *
 * @example
 * ```ts
 * export const incidentResolvedHook = defineHook({
 *   id: "incident.resolved",
 *   payload: z.object({ incidentId: z.string() }),
 * });
 * // emit:      await emitHook(incidentResolvedHook, { incidentId });
 * // subscribe: onHook(incidentResolvedHook, async ({ incidentId }) => { ... });
 * ```
 */
export function defineHook<S extends z.ZodType>({
  id,
  payload,
  bestEffort = false,
}: DefineHookInput<S>): Hook<z.output<S>> {
  return { id, payload: payload as z.ZodType<z.output<S>>, bestEffort };
}
