import { useState } from "react";
import {
  LinkHorizontal,
  LinkHorizontalOff,
  X,
  ChevronDown,
  ChevronUp,
  Send,
} from "lucide-react";
import {
  Button,
  SettingsSaveBar,
  DynamicForm,
  DynamicIcon,
  Label,
  MarkdownBlock,
  Spinner,
  Toggle,
  CopyableValue,
  ResultVerdictLine,
  StatusBadge,
  formatDate,
  useDisclosure,
  Panel,
} from "@checkstack/ui";
import type { ChannelFilter, MyChannelIdentity } from "@checkstack/notification-common";
import { simpleTestEnvelope, type PluginIcon } from "@checkstack/common";
import {
  deriveTestErrorMessage,
  deriveTestRejectionMessage,
  withoutSavedSecrets,
} from "./userChannelCard.logic";
import { ChannelIdentityPanel } from "./ChannelIdentityPanel";
import { ChannelFilterForm } from "./ChannelFilterForm";
import { channelFilterSummary } from "./channelFilter.logic";
import { withBrowserTimeZone } from "./userChannel.timeZone";

/** The settings as one string, keys in order, so two equal settings compare equal. */
function sortedEntries({ value }: { value: Record<string, unknown> }): string {
  return JSON.stringify(Object.entries(value).toSorted(([a], [b]) => a.localeCompare(b)));
}

/**
 * User channel data from getUserDeliveryChannels endpoint
 */
export interface UserDeliveryChannel {
  strategyId: string;
  displayName: string;
  description?: string;
  icon?: PluginIcon;
  contactResolution: {
    type: "auth-email" | "user-config" | "oauth-link" | "identity" | "custom";
  };
  enabled: boolean;
  isConfigured: boolean;
  linkedAt?: Date;
  userConfigSchema?: Record<string, unknown>;
  userConfig?: Record<string, unknown>;
  /** Secrets of the settings that are stored (dotted paths). */
  storedUserSecretFields: string[];
  /** Markdown instructions for users (connection guides, etc.) */
  userInstructions?: string;
  /** What the person receives here (their choice, or the channel's default). */
  filter: ChannelFilter;
}

export interface UserChannelCardProps {
  channel: UserDeliveryChannel;
  onToggle: (strategyId: string, enabled: boolean) => Promise<void>;
  onConnect: (strategyId: string) => Promise<void>;
  onDisconnect: (strategyId: string) => Promise<void>;
  onSaveConfig: (
    strategyId: string,
    config: Record<string, unknown>
  ) => Promise<void>;
  onSaveFilter: (strategyId: string, filter: ChannelFilter) => Promise<void>;
  onTest: (strategyId: string) => Promise<{ success: boolean; error?: string }>;
  saving?: boolean;
  connecting?: boolean;
  testing?: boolean;
  /** The person's address on a personal channel (`identity` resolution). */
  identity?: MyChannelIdentity;
  /** "Email not verified" notice for channels that use the account email. */
  emailNotice?: string;
}

/**
 * User card for managing their notification channel preferences.
 * Shows enable/disable, OAuth connect/disconnect, and user config form.
 */
export function UserChannelCard({
  channel,
  onToggle,
  onConnect,
  onDisconnect,
  onSaveConfig,
  onSaveFilter,
  onTest,
  saving,
  connecting,
  testing,
  identity,
  emailNotice,
}: UserChannelCardProps) {
  const disclosure = useDisclosure();
  const expanded = disclosure.open;
  const openingConfig = () =>
    withBrowserTimeZone({
      schema: channel.userConfigSchema,
      config: channel.userConfig ?? {},
    });
  const [userConfig, setUserConfig] =
    useState<Record<string, unknown>>(openingConfig);
  // The switch shows what the server has. While a change is being saved it
  // shows the requested value, until the server's state moves or the save fails.
  const [pendingSwitch, setPendingSwitch] = useState<{ value: boolean; before: boolean }>();
  const switchPending = pendingSwitch !== undefined && pendingSwitch.before === channel.enabled;
  if (pendingSwitch !== undefined && !switchPending) setPendingSwitch(undefined);
  const enabled = switchPending ? pendingSwitch.value : channel.enabled;
  const [configValid, setConfigValid] = useState(true); // Start true since existing config is valid
  // Holds the full error message from the last failed test so it can be shown
  // (and copied) inline. Toasts truncate to ~100 chars, which hid the actual
  // transport error; the operator needs the whole thing to diagnose.
  const [testError, setTestError] = useState<string | null>(null);

  const requiresOAuth = channel.contactResolution.type === "oauth-link";
  const hasUserConfigSchema =
    channel.userConfigSchema &&
    Object.keys(channel.userConfigSchema).length > 0;
  // A `custom` channel resolves the person itself; it only asks for settings
  // when it declares a user-config schema.
  const requiresUserConfig =
    channel.contactResolution.type === "user-config" ||
    (channel.contactResolution.type === "custom" && !!hasUserConfigSchema);
  const requiresIdentity = channel.contactResolution.type === "identity";
  const usesAccountEmail = channel.contactResolution.type === "auth-email";
  const isLinked = !!channel.linkedAt;

  // Determine if channel can be enabled
  const canEnable = () => {
    if (requiresOAuth && !isLinked) return false;
    if (requiresUserConfig && !channel.isConfigured) return false;
    if (requiresIdentity && !channel.isConfigured) return false;
    return true;
  };

  const handleToggle = async () => {
    const newEnabled = !enabled;
    if (!canEnable() && newEnabled) {
      // Can't enable - missing requirements
      return;
    }
    setPendingSwitch({ value: newEnabled, before: channel.enabled });
    try {
      await onToggle(channel.strategyId, newEnabled);
    } catch {
      // The page's mutation reports the failure; the switch goes back.
      setPendingSwitch(undefined);
    }
  };

  const handleConnect = async () => {
    await onConnect(channel.strategyId);
  };

  const handleDisconnect = async () => {
    await onDisconnect(channel.strategyId);
  };

  // A channel nobody has set up yet opens with suggestions, not with changes: a
  // person who only looks at it has nothing to save or to lose.
  const configDirty =
    sortedEntries({ value: userConfig }) !==
    sortedEntries({ value: channel.userConfig ?? openingConfig() });
  const handleSaveConfig = async () => {
    const saved = userConfig;
    try {
      await onSaveConfig(channel.strategyId, saved);
    } catch {
      // The page's mutation reports the failure; what was typed stays.
      return;
    }
    // The server never returns a secret, so a typed one would stay in the form
    // and read as an unsaved change.
    setUserConfig((current) =>
      withoutSavedSecrets({ schema: channel.userConfigSchema ?? {}, saved, current }),
    );
  };

  const handleTest = async () => {
    // Clear any stale error so a retry starts from a clean slate. A passing
    // test is toasted by the page's mutation; the card only owns the failure.
    setTestError(null);
    try {
      const message = deriveTestErrorMessage(await onTest(channel.strategyId));
      if (message !== null) {
        setTestError(message);
      }
    } catch (error) {
      // A rejected mutation (transport / auth failure) never reaches the
      // success/error contract above - surface its message here too.
      setTestError(deriveTestRejectionMessage(error));
    }
  };

  const filterSummary = channelFilterSummary({ filter: channel.filter });

  // Connection state is a status signal: glyph + word (Porcelain
  // StatusBadge). Needing a connection / setup step reads as degraded,
  // active as up, merely disabled as a neutral word.
  const getStatusBadge = () => {
    if (requiresOAuth && !isLinked) {
      return <StatusBadge size="sm" status="degraded" label="Not connected" />;
    }
    if (requiresUserConfig && !channel.isConfigured) {
      return <StatusBadge size="sm" status="degraded" label="Setup required" />;
    }
    if (requiresIdentity && !channel.isConfigured) {
      const label =
        identity?.status === "paused"
          ? "Paused"
          : identity?.status === "suggested"
            ? "Waiting for you"
            : "Not connected";
      return <StatusBadge size="sm" status="degraded" label={label} />;
    }
    // Ready to use: the switch beside it says whether it is on, so no badge.
    return;
  };

  return (
    <Panel padding="none" className="relative overflow-hidden">
      {/* Header */}
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <div className="rounded-lg bg-surface-inset p-2">
            <DynamicIcon
              name={channel.icon}
              className="h-5 w-5 text-muted-foreground"
            />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold">{channel.displayName}</span>
              {getStatusBadge()}
            </div>
            {channel.description && (
              <p className="text-sm text-muted-foreground mt-0.5">
                {channel.description}
              </p>
            )}
            {filterSummary && (
              <p className="text-xs text-muted-foreground mt-1">{filterSummary}</p>
            )}
            {usesAccountEmail && emailNotice && (
              <p className="text-xs text-warning mt-1">{emailNotice}</p>
            )}
            {isLinked && channel.linkedAt && (
              <p className="text-xs text-muted-foreground mt-1">
                Connected {formatDate(channel.linkedAt)}
              </p>
            )}
            {/* Warning for OAuth strategies about shared targets */}
            {requiresOAuth && isLinked && (
              <p className="text-xs text-warning mt-1">
                Avoid shared targets (group chats) - transactional messages
                (e.g., password resets) may also be sent here.
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          {/* OAuth Connect/Disconnect */}
          {requiresOAuth &&
            (isLinked ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleDisconnect()}
                disabled={saving || connecting}
                className="text-destructive hover:text-destructive"
              >
                {connecting ? (
                  <Spinner size="sm" />
                ) : (
                  <LinkHorizontalOff className="h-4 w-4 mr-1" />
                )}
                Disconnect
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                onClick={() => void handleConnect()}
                disabled={saving || connecting}
              >
                {connecting ? (
                  <Spinner size="sm" />
                ) : (
                  <LinkHorizontal className="h-4 w-4 mr-1" />
                )}
                Connect
              </Button>
            ))}

          {/* On/off switch */}
          {canEnable() && (
            <div className="flex items-center gap-2">
              <Toggle
                id={`channel-enabled-${channel.strategyId}`}
                checked={enabled}
                onCheckedChange={() => void handleToggle()}
                disabled={saving}
              />
              <Label
                htmlFor={`channel-enabled-${channel.strategyId}`}
                className="text-sm font-medium"
              >
                {enabled ? "On" : "Off"}
              </Label>
            </div>
          )}

          {/* Test notification button - only show when channel is configured */}
          {channel.isConfigured && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void handleTest()}
              disabled={testing || saving}
              title="Send test notification"
              aria-label="Send test notification"
            >
              {testing ? (
                <Spinner size="sm" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Send test
            </Button>
          )}

          {/* Expand for the channel's settings */}
          <Button
            variant="ghost"
            size="sm"
            {...disclosure.triggerProps}
            aria-label="Channel settings"
          >
            {expanded ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </Button>
        </div>
      </div>

      {/* Test-notification failure: full, copyable error so operators can
          diagnose a misconfigured channel without opening the network console. */}
      {testError && (
        <div className="space-y-2 border-t bg-card p-4">
          <div className="flex items-start justify-between gap-2">
            <ResultVerdictLine
              subject="Test notification"
              result={simpleTestEnvelope({
                success: false,
                message: "the channel could not deliver it",
              })}
            />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setTestError(null)}
              aria-label="Dismiss error"
              className="-mr-1 -mt-1 h-6 w-6 shrink-0 p-0"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <CopyableValue value={testError} noun="Error message" />
        </div>
      )}

      {/* User config form */}
      {expanded && (
        <div id={disclosure.panelProps.id} className="border-t p-4 bg-surface-inset space-y-4">
          {/* User instructions block */}
          {hasUserConfigSchema && channel.userInstructions && (
            <Panel padding="lg">
              <MarkdownBlock size="sm">
                {channel.userInstructions}
              </MarkdownBlock>
            </Panel>
          )}

          {hasUserConfigSchema && channel.userConfigSchema && (
          <div className="space-y-4">
            <DynamicForm
              schema={channel.userConfigSchema}
              value={userConfig}
              onValueChange={setUserConfig}
              onDefaultsFilled={setUserConfig}
              onValidChange={setConfigValid}
              keepExistingSecretFields={channel.storedUserSecretFields}
            />
            <SettingsSaveBar
              className="mt-4"
              dirty={configDirty}
              allowUnchanged={channel.userConfig === undefined}
              pending={saving}
              blockedReason={configValid ? undefined : "Fill in the required settings."}
              onSave={() => void handleSaveConfig()}
              onDiscard={() => setUserConfig(openingConfig())}
            />
            </div>
          )}

          <div className={hasUserConfigSchema ? "border-t pt-4" : undefined}>
            <ChannelFilterForm
              strategyId={channel.strategyId}
              filter={channel.filter}
              saving={saving}
              onSave={(filter) => onSaveFilter(channel.strategyId, filter)}
            />
          </div>
        </div>
      )}

      {/* Personal channels: connect, confirm a suggestion, or see the address. */}
      {requiresIdentity && identity && <ChannelIdentityPanel identity={identity} />}

      {/* User instructions when not connected (for oauth-link channels) */}
      {!isLinked && channel.userInstructions && requiresOAuth && (
        <div className="border-t p-4 bg-surface-inset">
          <MarkdownBlock size="sm">{channel.userInstructions}</MarkdownBlock>
        </div>
      )}
    </Panel>
  );
}
