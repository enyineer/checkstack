import type { AfterPluginsReadyContext } from "@checkstack/backend-api";
import type { HookUnsubscribe } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { extractErrorMessage } from "@checkstack/common";
import { SYSTEM_SITUATION_CHANGED } from "@checkstack/catalog-common";
import type { SignalService } from "@checkstack/signal-common";
import type { RegisteredSystemHubContributor } from "./registry";

type OnHook = AfterPluginsReadyContext["onHook"];

/**
 * Subscribe to every hub contributor's change hooks and re-emit
 * `catalog.system.situation_changed` for the systems each payload names.
 *
 * Work-queue mode: exactly ONE pod handles each hook event, and the signal
 * service fans the broadcast out to every connected client, so a change is
 * signalled once, not once per pod. A failing broadcast is logged and never
 * retried into a storm (the hub reads stay correct without it; the signal
 * only refreshes open pages sooner).
 */
export function subscribeSystemHubChangeHooks({
  contributors,
  onHook,
  signalService,
  logger,
}: {
  contributors: RegisteredSystemHubContributor[];
  onHook: OnHook;
  signalService: Pick<SignalService, "broadcast">;
  logger: Pick<Logger, "warn">;
}): HookUnsubscribe[] {
  const unsubscribes: HookUnsubscribe[] = [];
  for (const { contributor } of contributors) {
    for (const [index, change] of (contributor.changeHooks ?? []).entries()) {
      unsubscribes.push(
        onHook({
          hook: change.hook,
          listener: async (payload) => {
            const systemIds = [...new Set(change.systemIds(payload))];
            for (const systemId of systemIds) {
              try {
                await signalService.broadcast({
                  signal: SYSTEM_SITUATION_CHANGED,
                  payload: {
                    systemId,
                    sourceId: contributor.id,
                  },
                });
              } catch (error) {
                logger.warn(
                  `Failed to broadcast system situation change for ${systemId}: ${extractErrorMessage(error)}`,
                );
              }
            }
          },
          options: {
            mode: "work-queue",
            workerGroup: `system-hub.${contributor.id}.${index}`,
            staleAfterSeconds: "never",
            maxRetries: 0,
          },
        }),
      );
    }
  }
  return unsubscribes;
}
