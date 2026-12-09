import { usePluginClient } from "@checkstack/frontend-api";
import { NotificationApi } from "@checkstack/notification-common";

/**
 * Done detection of the "Connect a notification channel" First steps step: the
 * person has at least one delivery channel that is switched on and configured
 * (linked account, address or settings). `undefined` while unknown.
 */
export function useHasConnectedChannel(): boolean | undefined {
  const client = usePluginClient(NotificationApi);
  const { data, isLoading, isError } = client.getUserDeliveryChannels.useQuery(
    undefined,
    { staleTime: 60_000 },
  );
  if (isLoading) return undefined;
  if (isError) return false;
  return (data ?? []).some((channel) => channel.enabled && channel.isConfigured);
}
