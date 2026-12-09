import {
  Button,
  LoadingSpinner,
  SettingsSection,
  useToast,
  toastError,
  toastSuccess,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import type { EnrichedSubscription } from "@checkstack/notification-common";
import {
  NotificationApi,
  pluginMetadata as notificationPluginMetadata,
} from "@checkstack/notification-common";
import { TipBanner } from "@checkstack/tips-frontend";

/**
 * Settings > Notifications > Subscriptions: WHAT you want to be reached
 * about (a system group, a specific incident severity).
 */
export const NotificationSubscriptionsSection = () => {
  const notificationClient = usePluginClient(NotificationApi);
  const toast = useToast();

  // Query: Subscriptions
  const { data: subscriptions = [], isLoading: subsLoading } =
    notificationClient.getSubscriptions.useQuery({});

  // Mutation: unsubscribe. The oRPC mutation already invalidates the owning
  // plugin's queries on success, so no manual refetch is needed here.
  const unsubscribeMutation = notificationClient.unsubscribe.useMutation({
    onSuccess: () => {
      toastSuccess(toast, "Unsubscribed successfully");
    },
    onError: (error) => {
      toastError(toast, "Failed to unsubscribe", error);
    },
  });

  const handleUnsubscribe = (groupId: string) => {
    unsubscribeMutation.mutate({ groupId });
  };

  return (
    <div className="space-y-6">
      <TipBanner
        plugin={notificationPluginMetadata}
        id="subscriptions.intro"
        gate={{ open: "Personal subscriptions: every signed-in user may do what it explains." }}
        title="Subscriptions decide what reaches you"
        description="A subscription is what you want to be reached about (a system group, a specific incident severity). Subscriptions are created from the dashboard or the system detail pages, then managed here. Configure how you are reached under Notification Settings."
      />

      <SettingsSection
        id="subscriptions"
        title="Subscriptions"
        description="What you are notified about. Subscribe from a system, group or incident; unsubscribe here."
      >
        {subsLoading ? (
          <LoadingSpinner />
        ) : (subscriptions as EnrichedSubscription[]).length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No active subscriptions.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {(subscriptions as EnrichedSubscription[]).map((sub) => (
              <li
                key={sub.groupId}
                className="flex items-center justify-between gap-4 py-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-foreground">
                    {sub.groupName}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {sub.groupDescription}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">
                    From: {sub.ownerPlugin}
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleUnsubscribe(sub.groupId)}
                  disabled={unsubscribeMutation.isPending}
                  className="shrink-0"
                >
                  Unsubscribe
                </Button>
              </li>
            ))}
          </ul>
        )}
      </SettingsSection>
    </div>
  );
};
