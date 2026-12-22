import { isStale, type WorkOutcome } from "@checkstack/backend-api";
import type { AfterPluginsReadyContext } from "@checkstack/backend-api";
/**
 * Public cross-plugin entity-change subscription service (reactive
 * automation engine §6.1 design decision).
 *
 * Other plugins (slo-backend, dependency-backend, …) must react to ANOTHER
 * domain's entity changes WITHOUT touching the internal `ENTITY_CHANGED`
 * hook, which stays unexported so `defineEntity` remains the only typed path
 * that EMITS a change. This service is the typed, validated path that
 * CONSUMES changes: a subscriber names the `kind` it cares about and gets a
 * handler called with `{ kind, id, prev, next, delta, changedFields, actor }`
 * for every matching change.
 *
 * ## Delivery semantics
 *
 * Two modes, picked by the subscriber (there is no default: either one, chosen by
 * accident, is a bug that only shows with several pods):
 *
 *   - `"broadcast"`: every instance's handler runs for every
 *     change. Correct for reactors that maintain PER-INSTANCE state — an
 *     in-memory cache to invalidate, a local fan-out, a websocket push. A
 *     cleanup reactor that must touch each instance wants this.
 *   - `"work-queue"`: exactly one instance in the cluster runs the handler
 *     per change (load-balanced, retried). Correct for "do this side-effect
 *     once per change" work (write a derived row, enqueue a notification).
 *     Requires a `workerGroup` so distinct subscribers don't share a claim.
 *
 * Subscriptions are registered eagerly (during another plugin's
 * `register`/`init`) and the actual `onHook` wiring is deferred until
 * automation-backend's `afterPluginsReady` (the only place `onHook` is
 * injected, §3.7) — exactly like the change emitter buffers emits.
 */
import {
  EntityChangedSchema,
  type EntityChanged,
} from "@checkstack/automation-common";
import {
  createOwnedList,
  type HookEventMeta,
  type HookUnsubscribe,
  type Logger,
} from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";

import { ENTITY_CHANGED_HOOK } from "./hook";
import type {
  OnEntityChanged,
  OnEntityChangedInput,
} from "@checkstack/automation-backend-api";

/** Type of the `onHook` fn injected in afterPluginsReady (mirrors backend-api). */
export type OnHookFn = AfterPluginsReadyContext["onHook"];

interface PendingSubscription {
  input: OnEntityChangedInput;
  /** The subscribing plugin; its id namespaces a work-queue `workerGroup`. */
  ownerPluginId: string;
  /** Set once wired; calling it unsubscribes the live hook. */
  liveUnsub?: HookUnsubscribe;
  /** True once the caller unsubscribed before wiring completed. */
  cancelled: boolean;
}

export interface EntityChangedSubscriptions {
  /** The `onEntityChanged` impl exposed on the entity extension point. */
  readonly onEntityChanged: OnEntityChanged;
  /**
   * `onEntityChanged` bound to the subscribing plugin: its subscriptions are
   * unsubscribed when the plugin is uninstalled.
   */
  forPlugin(args: { owner: { pluginId: string } }): {
    onEntityChanged: OnEntityChanged;
  };
  /**
   * Wire every pending (and future) subscription to the real `onHook`.
   * Called once from automation-backend's `afterPluginsReady`.
   */
  wire(args: { onHook: OnHookFn; logger: Logger }): void;
  /** Tear down every live subscription (cleanup). */
  disposeAll(): Promise<void>;
}

/**
 * Every subscription is registered through automation-backend's own `onHook`,
 * so worker groups share ONE plugin's namespace, where the event bus requires
 * them unique. Two plugins choosing the same name (healthcheck and push both
 * used "system-cleanup") collided and the second subscription was never wired.
 * Prefix the subscriber's plugin id so a name only has to be unique within the
 * plugin that picks it.
 */
export function qualifiedWorkerGroup({
  ownerPluginId,
  workerGroup,
}: {
  ownerPluginId: string;
  workerGroup: string;
}): string {
  return `${ownerPluginId}.${workerGroup}`;
}

export function createEntityChangedSubscriptions(): EntityChangedSubscriptions {
  // Owner-tracked (`automation.entityChangedSubscription`): subscriptions have
  // no id, but an uninstalled plugin's handlers must stop receiving changes.
  const pending = createOwnedList<PendingSubscription>({
    name: "automation.entityChangedSubscription",
    onRemoved: ({ item: sub }) => {
      sub.cancelled = true;
      const unsub = sub.liveUnsub;
      sub.liveUnsub = undefined;
      // Best effort: the plugin is going away, a failed unhook must not block it.
      void unsub?.({ deleteGroup: true }).catch(() => {});
    },
  });
  const PLATFORM_OWNER = { pluginId: "automation" } as const;
  let wiring:
    | { onHook: OnHookFn; logger: Logger }
    | undefined;

  /** Build the listener that validates + filters by kind + invokes handler. */
  function makeListener(
    sub: PendingSubscription,
    logger: Logger,
  ): (payload: EntityChanged, meta?: HookEventMeta) => Promise<WorkOutcome> {
    return async (payload) => {
      // Validate the wire payload (defensive — the hook is internal, but the
      // public API contract is the validated shape).
      const parsed = EntityChangedSchema.safeParse(payload);
      if (!parsed.success) {
        logger.warn(
          `onEntityChanged(${sub.input.kind}): dropping malformed ENTITY_CHANGED payload`,
        );
        return;
      }
      if (parsed.data.kind !== sub.input.kind) return;
      const { delivery } = sub.input;
      if (
        delivery.mode === "work-queue" &&
        isStale({
          since: new Date(parsed.data.occurredAt),
          staleAfterSeconds: delivery.staleAfterSeconds,
        })
      ) {
        return "stale";
      }
      try {
        return await sub.input.handler(parsed.data);
      } catch (error) {
        logger.warn(
          `onEntityChanged(${sub.input.kind}) handler threw: ${extractErrorMessage(error)}`,
        );
        // Work-queue delivery is retried by the queue, which needs the failure.
        // A broadcast handler is not run again.
        if (sub.input.delivery.mode === "work-queue") throw error;
      }
    };
  }

  /** Wire one subscription to the live hook. */
  function wireOne(
    sub: PendingSubscription,
    onHook: OnHookFn,
    logger: Logger,
  ): void {
    if (sub.cancelled) return;
    const delivery = sub.input.delivery;
    const listener = makeListener(sub, logger);
    const unsub =
      delivery.mode === "work-queue"
        ? onHook({
            hook: ENTITY_CHANGED_HOOK,
            listener,
            options: {
              mode: "work-queue",
              workerGroup: qualifiedWorkerGroup({
                ownerPluginId: sub.ownerPluginId,
                workerGroup: delivery.workerGroup,
              }),
              maxRetries: delivery.maxRetries,
              // Decided above, for changes of this kind only.
              staleAfterSeconds: "never",
            },
          })
        : onHook({
            hook: ENTITY_CHANGED_HOOK,
            listener,
            options: { mode: "broadcast" },
          });
    sub.liveUnsub = unsub;
  }

  const onEntityChangedFor =
    ({ owner }: { owner: { pluginId: string } }): OnEntityChanged =>
    (input) => {
    if (typeof input.kind !== "string" || input.kind.trim().length === 0) {
      throw new Error("onEntityChanged: `kind` must be a non-empty string");
    }
    if (
      input.delivery.mode === "work-queue" &&
      (!input.delivery.workerGroup ||
        input.delivery.workerGroup.trim().length === 0)
    ) {
      throw new Error(
        "onEntityChanged: work-queue delivery requires a non-empty `workerGroup`",
      );
    }

    const sub: PendingSubscription = { input, ownerPluginId: owner.pluginId, cancelled: false };
    pending.add({ owner, item: sub });
    // If wiring already happened, wire immediately.
    if (wiring) wireOne(sub, wiring.onHook, wiring.logger);

    return async () => {
      sub.cancelled = true;
      if (sub.liveUnsub) {
        const unsub = sub.liveUnsub;
        sub.liveUnsub = undefined;
        await unsub();
      }
    };
  };

  return {
    onEntityChanged: onEntityChangedFor({ owner: PLATFORM_OWNER }),
    forPlugin: ({ owner }) => ({ onEntityChanged: onEntityChangedFor({ owner }) }),
    wire({ onHook, logger }) {
      wiring = { onHook, logger };
      for (const sub of pending.list()) {
        if (!sub.liveUnsub) wireOne(sub, onHook, logger);
      }
    },
    async disposeAll() {
      for (const sub of pending.list()) {
        sub.cancelled = true;
        if (sub.liveUnsub) {
          const unsub = sub.liveUnsub;
          sub.liveUnsub = undefined;
          try {
            await unsub();
          } catch {
            // best-effort cleanup
          }
        }
      }
    },
  };
}
