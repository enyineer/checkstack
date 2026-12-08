import { useState } from "react";
import {
  Button,
  DynamicForm,
  LoadingSpinner,
  SettingsPageLayout,
  SettingsSection,
  useInitOnceForKey,
  useToast,
  toastError,
  toastSuccess,
} from "@checkstack/ui";
import {
  usePluginClient,
  useSettingsSectionShown,
} from "@checkstack/frontend-api";
import { NotificationApi } from "@checkstack/notification-common";
import {
  StrategyCard,
  type DeliveryStrategy,
} from "../components/StrategyCard";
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
  const toast = useToast();
  const [saving, setSaving] = useState<string | undefined>();
  const { data: strategies = [], isLoading } =
    notificationClient.getDeliveryStrategies.useQuery({});
  const updateStrategy = notificationClient.updateDeliveryStrategy.useMutation(
    {
      onSuccess: () => {
        toastSuccess(toast, "Updated delivery channel");
        setSaving(undefined);
      },
      onError: (error) => {
        toastError(toast, "Failed to update channel", error);
        setSaving(undefined);
      },
    },
  );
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
            <StrategyCard
              key={strategy.qualifiedId}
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
          ))}
        </div>
      )}
    </SettingsSection>
  );
}

function RetentionSection() {
  const notificationClient = usePluginClient(NotificationApi);
  const toast = useToast();
  const [value, setValue] = useState<Record<string, unknown>>({
    retentionDays: 30,
    enabled: false,
  });
  const [valid, setValid] = useState(true);
  const { data: schema } = notificationClient.getRetentionSchema.useQuery({});
  // gcTime: 0 so a warm cache cannot race the one-shot seed below.
  const { data: fetched, isLoading } =
    notificationClient.getRetentionSettings.useQuery({}, { gcTime: 0 });
  useInitOnceForKey(
    fetched,
    fetched ? "notification-retention-loaded" : null,
    (settings) => setValue(settings),
  );
  const save = notificationClient.setRetentionSettings.useMutation({
    onSuccess: () => toastSuccess(toast, "Retention saved"),
    onError: (error) => toastError(toast, "Failed to save retention", error),
  });

  return (
    <SettingsSection
      id="retention"
      title="Retention"
      description="How long notifications are kept before they are deleted."
    >
      {isLoading || !schema ? (
        <LoadingSpinner />
      ) : (
        <div className="space-y-4">
          <DynamicForm
            schema={schema as Record<string, unknown>}
            value={value}
            onChange={setValue}
            onValidChange={setValid}
          />
          <Button
            onClick={() =>
              save.mutate(value as { enabled: boolean; retentionDays: number })
            }
            disabled={save.isPending || !valid}
          >
            {save.isPending ? "Saving..." : "Save retention"}
          </Button>
        </div>
      )}
    </SettingsSection>
  );
}
