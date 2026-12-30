import { usePluginClient } from "@checkstack/frontend-api";
import { NotificationApi } from "@checkstack/notification-common";

/**
 * Done detection of the "Connect a notification channel" First steps step: the
 * person has at least one delivery channel that is switched on and configured
 * (linked account, address or settings). `undefined` while unknown.
 */
export function useHasConnectedChannel(): boolean | undefined {
  const client = usePluginClient(NotificationApi);
  const read = client.getUserDeliveryChannels.useGatedQuery(undefined, {
    staleTime: 60_000,
  });
  if (read.state === "loading" || read.state === "idle") return undefined;
  // Unknown is "not done" (the step stays offered), never a hidden step.
  if (read.state !== "ready") return false;
  return read.data.some((channel) => channel.enabled && channel.isConfigured);
}

/**
 * Why followed alerts reach only the bell: no connected channel, or every
 * connected channel takes on-call alerts only. `undefined` while unknown or
 * when at least one channel sends them.
 */
export function useBellOnlyReason(): "no-channel" | "on-call-only" | undefined {
  const client = usePluginClient(NotificationApi);
  const read = client.getUserDeliveryChannels.useGatedQuery(undefined, {
    staleTime: 60_000,
  });
  if (read.state !== "ready") return read.state === "error" ? "no-channel" : undefined;
  const connected = read.data.filter((channel) => channel.enabled && channel.isConfigured);
  if (connected.length === 0) return "no-channel";
  return connected.every((channel) => channel.filter.send === "on-call")
    ? "on-call-only"
    : undefined;
}

/**
 * Done detection of the admin-only "Turn on a delivery channel" First steps
 * step: at least one delivery strategy is enabled for everyone. `undefined`
 * while unknown.
 */
export function useHasEnabledDeliveryChannel(): boolean | undefined {
  const client = usePluginClient(NotificationApi);
  // Gated: only a notification admin may read the strategies (and only they
  // see this step); everyone else would get a guaranteed 403.
  const read = client.getDeliveryStrategies.useGatedQuery({}, { staleTime: 60_000 });
  if (read.state === "loading" || read.state === "idle") return undefined;
  if (read.state !== "ready") return false;
  return read.data.some((strategy) => strategy.enabled);
}
