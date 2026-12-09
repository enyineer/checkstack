import { useState } from "react";
import {
  LoadingSpinner,
  SettingsPageLayout,
  SettingsSection,
  useToast,
  toastError,
  toastSuccess,
} from "@checkstack/ui";
import {
  usePluginClient,
  useSettingsSectionShown,
} from "@checkstack/frontend-api";
import {
  NotificationApi,
  pluginMetadata as notificationPluginMetadata,
} from "@checkstack/notification-common";
import { TipBanner } from "@checkstack/tips-frontend";
import {
  UserChannelCard,
  type UserDeliveryChannel,
} from "../components/UserChannelCard";
import { NotificationSubscriptionsSection } from "../components/NotificationSubscriptionsSection";
import { DeliveryScheduleSection } from "../components/DeliveryScheduleSection";
import { ChatAccountsSection } from "../components/ChatAccountsSection";

/**
 * Settings > Personal > Notifications: how you are reached (your channels)
 * and what about (your subscriptions). Organization-wide delivery channels,
 * retention and delivery attempts live on Settings > Notification routing.
 */
export const NotificationSettingsPage = () => {
  const showChannels = useSettingsSectionShown("channels");
  const showSchedule = useSettingsSectionShown("schedule");
  const showChatAccounts = useSettingsSectionShown("chat-accounts");
  const showSubscriptions = useSettingsSectionShown("subscriptions");

  return (
    <SettingsPageLayout title="Notifications">
      <div className="space-y-6">
        <TipBanner
          plugin={notificationPluginMetadata}
          id="settings.intro"
          gate={{ open: "Personal settings: every signed-in user may do what it explains." }}
          title="Two pieces fit together: channels and subscriptions"
          description="A channel is how you'd like to be reached (Slack DM, email, Telegram, etc.). A subscription is what you want to be reached about (a system group, a specific incident severity). Connect at least one channel, then subscribe from a system, group or incident."
        />
        {showChannels && <UserChannelsSection />}
        {showSchedule && <DeliveryScheduleSection />}
        {showChatAccounts && <ChatAccountsSection />}
        {showSubscriptions && <NotificationSubscriptionsSection />}
      </div>
    </SettingsPageLayout>
  );
};

function UserChannelsSection() {
  const notificationClient = usePluginClient(NotificationApi);
  const toast = useToast();
  const [channelSaving, setChannelSaving] = useState<string | undefined>();
  const [channelConnecting, setChannelConnecting] = useState<
    string | undefined
  >();
  const [channelTesting, setChannelTesting] = useState<string | undefined>();

  const {
    data: userChannels = [],
    isLoading: channelsLoading,
    refetch: refetchChannels,
  } = notificationClient.getUserDeliveryChannels.useQuery({});

  const setUserPreferenceMutation =
    notificationClient.setUserDeliveryPreference.useMutation({
      onSuccess: () => {
        toastSuccess(toast, "Updated notification channel");
        void refetchChannels();
        setChannelSaving(undefined);
      },
      onError: (error) => {
        toastError(toast, "Failed to update preference", error);
        setChannelSaving(undefined);
      },
    });

  const unlinkChannelMutation =
    notificationClient.unlinkDeliveryChannel.useMutation({
      onSuccess: () => {
        toastSuccess(toast, "Disconnected notification channel");
        void refetchChannels();
        setChannelSaving(undefined);
      },
      onError: (error) => {
        toastError(toast, "Failed to disconnect", error);
        setChannelSaving(undefined);
      },
    });

  const getOAuthUrlMutation =
    notificationClient.getDeliveryOAuthUrl.useMutation({
      onSuccess: (data) => {
        globalThis.location.href = data.authUrl;
      },
      onError: (error) => {
        toastError(toast, "Failed to start OAuth flow", error);
        setChannelConnecting(undefined);
      },
    });

  const sendTestMutation = notificationClient.sendTestNotification.useMutation({
    onSuccess: (data) => {
      // A failed test resolves with `{ success: false, error }`; the card
      // shows the copyable error, so only toast on a pass.
      if (data.success) {
        toastSuccess(toast, "Test notification sent");
      }
    },
    onSettled: () => {
      setChannelTesting(undefined);
    },
  });

  const channels = userChannels as UserDeliveryChannel[];

  return (
    <SettingsSection
      id="channels"
      title="Your channels"
      description="How you are reached. Connect accounts and turn channels on or off."
    >
      {channelsLoading ? (
        <LoadingSpinner />
      ) : channels.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No notification channels are available yet. An administrator turns
          channels on under Notification routing.
        </p>
      ) : (
        <div className="space-y-3">
          {channels.map((channel) => (
            <UserChannelCard
              key={channel.strategyId}
              channel={channel}
              onToggle={async (strategyId, enabled) => {
                setChannelSaving(strategyId);
                await setUserPreferenceMutation.mutateAsync({
                  strategyId,
                  enabled,
                });
              }}
              onConnect={async (strategyId) => {
                setChannelConnecting(strategyId);
                await getOAuthUrlMutation.mutateAsync({
                  strategyId,
                  returnUrl: globalThis.location.pathname,
                });
              }}
              onDisconnect={async (strategyId) => {
                setChannelSaving(strategyId);
                await unlinkChannelMutation.mutateAsync({ strategyId });
              }}
              onSaveConfig={async (strategyId, userConfig) => {
                setChannelSaving(strategyId);
                const current = channels.find(
                  (c) => c.strategyId === strategyId,
                );
                await setUserPreferenceMutation.mutateAsync({
                  strategyId,
                  enabled: current?.enabled ?? false,
                  userConfig,
                });
              }}
              onTest={async (strategyId) => {
                setChannelTesting(strategyId);
                return sendTestMutation.mutateAsync({ strategyId });
              }}
              saving={channelSaving === channel.strategyId}
              connecting={channelConnecting === channel.strategyId}
              testing={channelTesting === channel.strategyId}
            />
          ))}
        </div>
      )}
    </SettingsSection>
  );
}
