import { CHANGES_SAVED } from "@checkstack/common";
import {
  LoadingSpinner,
  QueryBoundary,
  SettingsForm,
  SettingsPageLayout,
  SettingsSection,
} from "@checkstack/ui";
import {
  usePluginClient,
  useSettingsSectionShown,
} from "@checkstack/frontend-api";
import {
  NotificationApi,
  retentionSettings,
} from "@checkstack/notification-common";
import { DeliveryChannelList } from "../components/DeliveryChannelList";
import type { DeliveryStrategy } from "../components/deliveryChannels.logic";
import { DeliveryAttemptsSection } from "./DeliveryAttemptsPage";

/**
 * Settings > Organization > Notification routing: which delivery channels
 * exist for everyone, how long notifications are kept, and the delivery
 * attempts inspector. Every section needs the notification admin rule (the
 * settings shell gates them from `notificationRoutingSettingsPage`).
 */
export const NotificationRoutingPage = () => {
  const showChannels = useSettingsSectionShown("channels");
  const showRetention = useSettingsSectionShown("retention");
  const showAttempts = useSettingsSectionShown("attempts");
  return (
    <SettingsPageLayout title="Notification routing">
      {showChannels && <DeliveryChannelsSection />}
      {showRetention && <RetentionSection />}
      {showAttempts && <DeliveryAttemptsSection />}
    </SettingsPageLayout>
  );
};

function DeliveryChannelsSection() {
  const notificationClient = usePluginClient(NotificationApi);
  const strategiesRead = notificationClient.getDeliveryStrategies.useGatedQuery({});
  return (
    <SettingsSection
      id="channels"
      title="Delivery channels"
      description="The ways people can get notifications (email, Slack, Telegram, ...). Open one to set it up, test it and turn it on. Sending automation messages to a Teams or Webex channel? Those accounts are set up under Integrations."
    >
      <QueryBoundary
        query={strategiesRead}
        resource="delivery channels"
        loading={<LoadingSpinner />}
        empty={
          <p className="text-sm text-muted-foreground">
            No notification channels are installed yet. Install a notification
            plugin (for example email or Slack) to offer one.
          </p>
        }
      >
        {(strategies) => (
          <DeliveryChannelList strategies={strategies as DeliveryStrategy[]} />
        )}
      </QueryBoundary>
    </SettingsSection>
  );
}

function RetentionSection() {
  const notificationClient = usePluginClient(NotificationApi);
  // gcTime: 0 so a warm cache cannot race the one-shot seed in the form.
  const fetched = notificationClient.getRetentionSettings.useGatedQuery(
    {},
    { gcTime: 0 },
  );
  const save = notificationClient.setRetentionSettings.useMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the retention" },
  });

  return (
    <SettingsSection
      id="retention"
      title="Retention"
      description="How long notifications are kept before they are deleted."
    >
      {/* A failed read shows the error, never a defaults-seeded form that
          would overwrite the stored retention on save. */}
      <QueryBoundary query={fetched} resource="retention settings">
        {(value) => (
          <SettingsForm
            settings={retentionSettings}
            value={value}
            onSave={(next) => save.mutate(next)}
            pending={save.isPending}
            saveLabel="Save retention"
          />
        )}
      </QueryBoundary>
    </SettingsSection>
  );
}
