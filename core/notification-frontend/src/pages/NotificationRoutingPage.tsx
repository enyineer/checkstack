import { useState } from "react";
import {
  LoadingSpinner,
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
import {
  StrategyCard,
  type DeliveryStrategy,
} from "../components/StrategyCard";
import { DeliveryAttemptsSection } from "./DeliveryAttemptsPage";
import { ChannelIdentityAdminPanel } from "../components/ChannelIdentityAdminPanel";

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
  const [saving, setSaving] = useState<string | undefined>();
  const { data: strategies = [], isLoading } =
    notificationClient.getDeliveryStrategies.useGatedQuery({});
  const updateStrategy = notificationClient.updateDeliveryStrategy.useMutation({
    toast: { ok: "Updated delivery channel", fail: "Failed to update channel" },
    onSuccess: () => {
      setSaving(undefined);
    },
    onError: () => {
      setSaving(undefined);
    },
  });
  const list = strategies as DeliveryStrategy[];

  return (
    <SettingsSection
      id="channels"
      title="Delivery channels"
      description="The channels people can connect (email, Slack, Telegram, ...), and their configuration."
    >
      {isLoading ? (
        <LoadingSpinner />
      ) : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No delivery channels are installed. Plugins register delivery
          channels.
        </p>
      ) : (
        <div className="space-y-3">
          {list.map((strategy) => (
            <div key={strategy.qualifiedId} className="space-y-2">
              <StrategyCard
                strategy={strategy}
                onUpdate={async (strategyId, enabled, config, layoutConfig) => {
                  setSaving(strategyId);
                  await updateStrategy.mutateAsync({
                    strategyId,
                    enabled,
                    config,
                    layoutConfig,
                  });
                }}
                saving={saving === strategy.qualifiedId}
              />
              {/* Personal channels: sign-in, matching, coverage, invites. */}
              {strategy.contactResolution.type === "identity" &&
                strategy.enabled && (
                  <ChannelIdentityAdminPanel
                    strategyId={strategy.qualifiedId}
                  />
                )}
            </div>
          ))}
        </div>
      )}
    </SettingsSection>
  );
}

function RetentionSection() {
  const notificationClient = usePluginClient(NotificationApi);
  // gcTime: 0 so a warm cache cannot race the one-shot seed in the form.
  const { data: fetched } = notificationClient.getRetentionSettings.useGatedQuery(
    {},
    { gcTime: 0 },
  );
  const save = notificationClient.setRetentionSettings.useMutation({
    toast: { ok: "Retention saved", fail: "Failed to save retention" },
  });

  return (
    <SettingsSection
      id="retention"
      title="Retention"
      description="How long notifications are kept before they are deleted."
    >
      <SettingsForm
        settings={retentionSettings}
        value={fetched}
        onSave={(value) => save.mutate(value)}
        saving={save.isPending}
        saveLabel="Save retention"
      />
    </SettingsSection>
  );
}
