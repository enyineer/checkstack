import { doneText, CHANGES_SAVED } from "@checkstack/common";
import { useEffect, useMemo, useState } from "react";
import { Navigate, useLocation } from "react-router";
import {
  QueryBoundary,
  SettingsPageLayout,
  SettingsSection,
  useToast,
  toastSuccess,
} from "@checkstack/ui";
import { AuthApi } from "@checkstack/auth-common";
import {
  emailNotice,
  readIdentityReturn,
  stripIdentityReturn,
} from "../components/channelIdentity.logic";
import {
  readyData,
  usePluginClient,
  useSettingsSectionShown,
} from "@checkstack/frontend-api";
import {
  CHAT_ACCOUNTS_SECTION,
  NotificationApi,
  chatLinkPath,
  pluginMetadata as notificationPluginMetadata,
} from "@checkstack/notification-common";
import { TipBanner } from "@checkstack/tips-frontend";
import {
  UserChannelCard,
  type UserDeliveryChannel,
} from "../components/UserChannelCard";
import { FollowingSection } from "../components/FollowingSection";
import { NoChannelsNotice } from "../components/NoChannelsNotice";
import { DeliveryScheduleSection } from "../components/DeliveryScheduleSection";
import { ChatAccountsSection } from "../components/ChatAccountsSection";
import {
  readLinkClicker,
  readLinkRequestId,
} from "../components/deliverySchedule.logic";

/**
 * Settings > Personal > Notification settings: how you are reached (your channels)
 * and what about (your subscriptions). Organization-wide delivery channels,
 * retention and delivery attempts live on Settings > Notification routing.
 */
export const NotificationSettingsPage = () => {
  const showChannels = useSettingsSectionShown("channels");
  const showSchedule = useSettingsSectionShown("schedule");
  const showChatAccounts = useSettingsSectionShown(CHAT_ACCOUNTS_SECTION);
  const showSubscriptions = useSettingsSectionShown("subscriptions");
  const { search } = useLocation();
  const linkRequest = readLinkRequestId({ search });

  // Chat messages from before the section was part of the link still point at
  // this page: the code is asked for in "Linked chat accounts".
  if (linkRequest && !showChatAccounts) {
    return (
      <Navigate
        replace
        to={chatLinkPath({
          challengeId: linkRequest,
          clicker: readLinkClicker({ search }),
        })}
      />
    );
  }

  return (
    <SettingsPageLayout title="Notifications">
      <div className="space-y-6">
        {showChannels && <TipBanner
          plugin={notificationPluginMetadata}
          id="settings.intro"
          gate={{ open: "Personal settings: every signed-in user may do what it explains." }}
          title="Two pieces fit together: channels and follows"
          description="A channel is how you'd like to be reached (Slack DM, email, Telegram, etc.). What you follow decides what you hear about: a system, a group, an incident, or everything of one kind. Connect at least one channel, then use the Follow button wherever something is shown."
        />}
        {showChannels && <UserChannelsSection />}
        {showSchedule && <DeliveryScheduleSection />}
        {showChatAccounts && <ChatAccountsSection />}
        {showSubscriptions && <FollowingSection />}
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

  const channelsRead = notificationClient.getUserDeliveryChannels.useGatedQuery({});
  // Card enhancements (identity status, account email notice): without them
  // a card shows its plain channel state.
  const identities = readyData(notificationClient.getMyChannelIdentities.useGatedQuery({}));
  const identityByStrategy = useMemo(
    () => new Map((identities ?? []).map((identity) => [identity.strategyId, identity])),
    [identities],
  );
  const profile = readyData(usePluginClient(AuthApi).getCurrentUserProfile.useGatedQuery({}));
  const accountEmailNotice = profile ? emailNotice(profile) : undefined;

  // Back from "Sign in with <channel>": say what happened, then clean the URL.
  useEffect(() => {
    const result = readIdentityReturn({ search: globalThis.location.search });
    if (!result) return;
    if (result.kind === "error") {
      toast.error(result.message);
    } else if (result.kind === "connected") {
      toastSuccess(toast, result.address ? `Connected as ${result.address}.` : "Connected.");
    }
    globalThis.history.replaceState(
      null,
      "",
      `${globalThis.location.pathname}${stripIdentityReturn({ search: globalThis.location.search })}${globalThis.location.hash}`,
    );
  }, [toast]);

  const setUserPreferenceMutation =
    notificationClient.setUserDeliveryPreference.useMutation({
      toast: { ok: CHANGES_SAVED, fail: "Could not save the setting" },
      onSuccess: () => {
        setChannelSaving(undefined);
      },
      onError: () => {
        setChannelSaving(undefined);
      },
    });

  const unlinkChannelMutation =
    notificationClient.unlinkDeliveryChannel.useMutation({
      toast: { ok: doneText({ thing: "Channel", done: "disconnected" }), fail: "Could not disconnect" },
      onSuccess: () => {
        setChannelSaving(undefined);
      },
      onError: () => {
        setChannelSaving(undefined);
      },
    });

  const getOAuthUrlMutation =
    notificationClient.getDeliveryOAuthUrl.useMutation({
      toast: { fail: "Could not start the sign-in" },
      onSuccess: (data) => {
        globalThis.location.href = data.authUrl;
      },
      onError: () => {
        setChannelConnecting(undefined);
      },
    });

  const sendTestMutation = notificationClient.sendTestNotification.useMutation({
    onSuccess: (data) => {
      // A failed test resolves with `{ success: false, error }`; the card
      // shows the copyable error, so only toast on a pass.
      if (data.success) {
        toastSuccess(toast, "Test notification sent.");
      }
    },
    onSettled: () => {
      setChannelTesting(undefined);
    },
  });

  return (
    <SettingsSection
      id="channels"
      title="Your channels"
      description="How you are reached. Connect accounts and turn channels on or off."
    >
      <QueryBoundary
        query={channelsRead}
        resource="your channels"
        kind="cards"
        empty={<NoChannelsNotice />}
      >
        {(userChannels) => {
          const channels = userChannels as UserDeliveryChannel[];
          return (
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
              onSaveFilter={async (strategyId, filter) => {
                setChannelSaving(strategyId);
                await setUserPreferenceMutation.mutateAsync({
                  strategyId,
                  enabled: channel.enabled,
                  filter,
                });
              }}
              onTest={async (strategyId) => {
                setChannelTesting(strategyId);
                return sendTestMutation.mutateAsync({ strategyId });
              }}
              saving={channelSaving === channel.strategyId}
              connecting={channelConnecting === channel.strategyId}
              testing={channelTesting === channel.strategyId}
              identity={identityByStrategy.get(channel.strategyId)}
              emailNotice={accountEmailNotice}
            />
          ))}
        </div>
          );
        }}
      </QueryBoundary>
    </SettingsSection>
  );
}
