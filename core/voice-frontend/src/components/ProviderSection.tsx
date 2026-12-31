import { CHANGES_SAVED } from "@checkstack/common";
import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  VoiceApi,
  voiceSettingsPage,
  type SpeechReadiness,
  type VoiceProviderInfo,
} from "@checkstack/voice-common";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  DynamicForm,
  OptionCard,
  OptionCardGroup,
  LoadingSpinner,
  QueryErrorState,
  SettingsLink,
  SettingsSaveBar,
  type JsonSchema,
} from "@checkstack/ui";
import {
  activationBlockReason,
  useVoiceRequirement,
} from "./SpeechRequirementStep";
import { ProviderHealthNotice } from "./ProviderHealthNotice";

function ProviderForm({
  provider,
  readiness,
  voiceStep,
}: {
  provider: VoiceProviderInfo;
  readiness: SpeechReadiness | undefined;
  voiceStep: React.ReactElement;
}): React.ReactElement {
  const client = usePluginClient(VoiceApi);
  const view = client.getProviderConfig.useGatedQuery(
    { providerId: provider.id },
    { gcTime: 0, keepOnError: true },
  );
  const [value, setValue] = React.useState<Record<string, unknown>>();
  const save = client.setProviderConfig.useGatedMutation({
    toast: {
      ok: CHANGES_SAVED,
      fail: "Could not save the provider settings",
    },
    // The server never returns a secret, so the typed values would read as
    // unsaved changes for good: drop them for the stored settings. Edits made
    // while the save was running stay.
    onSuccess: async (_, { config }) => {
      await view.refetch();
      setValue((current) => (current === config ? undefined : current));
    },
  });
  const activate = client.setActiveProvider.useGatedMutation({
    toast: {
      ok: `${provider.displayName} places calls now.`,
      fail: "Could not choose the provider",
    },
  });

  if (view.state === "loading") return <LoadingSpinner />;
  if (view.state === "error") {
    return (
      <QueryErrorState
        error={view.error}
        resource="the provider settings"
        onRetry={() => void view.refetch()}
      />
    );
  }
  if (view.state === "denied")
    return (
      <p className="text-sm text-muted-foreground">
        You may not change provider settings.
      </p>
    );
  if (view.state !== "ready") return <LoadingSpinner />;
  const schema = view.data.schema as JsonSchema;
  const properties = schema.properties ?? {};
  // Only a secret that is actually stored may be left empty to keep it: on a
  // fresh provider an empty secret is simply not filled in yet.
  const secretFields = view.data.storedSecretFields;
  const current =
    value ?? (view.data.config as Record<string, unknown> | undefined) ?? {};
  const hasFields = Object.keys(properties).length > 0;
  // Edited and different from what is stored.
  const dirty =
    value !== undefined &&
    JSON.stringify(value) !== JSON.stringify(view.data.config ?? {});
  // A provider on which Checkstack speaks cannot be activated without a voice (the backend enforces it too).
  const blockReason = provider.usesPlatformSpeech
    ? activationBlockReason({ readiness })
    : undefined;

  return (
    <div className="space-y-4">
      {provider.usesPlatformSpeech && voiceStep}
      {hasFields ? (
        <DynamicForm
          schema={schema}
          value={current}
          onValueChange={setValue}
          // Shown, and stored with the next save; Save stays off until an edit.
          onDefaultsFilled={() => {}}
          keepExistingSecretFields={secretFields}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          This provider has no settings.
        </p>
      )}
      <SettingsSaveBar
        dirty={dirty}
        pending={save.isPending}
        blockedReason={
          save.allowed ? undefined : "You may not change provider settings."
        }
        onSave={() =>
          save.mutate({ providerId: provider.id, config: current })
        }
        onDiscard={() => setValue(undefined)}
      >
        <Button
          variant="secondary"
          disabled={
            provider.active ||
            activate.isPending ||
            !activate.allowed ||
            blockReason !== undefined
          }
          aria-describedby={
            blockReason === undefined ? undefined : "activate-blocked-reason"
          }
          onClick={() => activate.mutate({ providerId: provider.id })}
        >
          {provider.active
            ? "Places calls now"
            : "Use this provider"}
        </Button>
      </SettingsSaveBar>
      {blockReason !== undefined && !provider.active && (
        <p
          id="activate-blocked-reason"
          className="text-sm text-muted-foreground"
          data-testid="activate-blocked-reason"
        >
          {blockReason}
        </p>
      )}
    </div>
  );
}

/** The phone provider settings: which provider places calls and its credentials. */
export function ProviderSection(): React.ReactElement {
  const client = usePluginClient(VoiceApi);
  const providers = client.listProviders.useGatedQuery({}, { gcTime: 0, keepOnError: true });
  const status = client.getVoiceStatus.useGatedQuery();
  const [selectedId, setSelectedId] = React.useState<string>();
  const { readiness, step: voiceStep } = useVoiceRequirement();

  if (providers.state === "loading") return <LoadingSpinner />;
  if (providers.state === "error") {
    return (
      <QueryErrorState
        error={providers.error}
        resource="the phone providers"
        onRetry={() => void providers.refetch()}
      />
    );
  }
  if (providers.state === "denied")
    return (
      <p className="text-sm text-muted-foreground">
        You may not see the phone providers.
      </p>
    );
  if (providers.state !== "ready") return <LoadingSpinner />;
  const list = providers.data.providers;
  // Nothing is chosen for the reader: a new installation has no provider yet.
  const selected =
    list.find((p) => p.id === selectedId) ?? list.find((p) => p.active);
  const tts = status.state === "ready" ? status.data.tts : undefined;
  // A provider with its own voice places calls without one of ours.
  const needsVoice = list.some((p) => p.active && p.usesPlatformSpeech);
  const statusFailed = needsVoice && status.state === "error";

  return (
    <div className="space-y-4">
      <ProviderHealthNotice />
      {statusFailed && (
        <Alert tone="warning">
          <AlertTitle>Could not check the voices</AlertTitle>
          <AlertDescription>
            Checkstack could not find out whether calls have a voice to speak
            with. Reload the page to try again.
          </AlertDescription>
        </Alert>
      )}
      {needsVoice && tts && !tts.available && (
        <Alert tone="danger">
          <AlertTitle>Calls have no voice</AlertTitle>
          <AlertDescription>
            {tts.reason ?? "No voice is ready."} Calls cannot be placed until
            one is ready. See{" "}
            <SettingsLink page={voiceSettingsPage} section="speech" />.
          </AlertDescription>
        </Alert>
      )}
      {list.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No phone provider is installed. Install a provider plugin (SIP or
          Twilio) to place calls.
        </p>
      ) : (
        <>
          <OptionCardGroup
            ariaLabel="Phone providers"
            columns={3}
            value={selected?.id ?? null}
            onValueChange={setSelectedId}
          >
            {list.map((provider) => (
              <OptionCard
                key={provider.id}
                value={provider.id}
                title={provider.displayName}
                badge={
                  provider.active || !provider.configured ? (
                    <span className="flex flex-col items-end gap-1">
                      {provider.active && <Badge variant="outline">Active</Badge>}
                      {!provider.configured && (
                        <Badge variant="outline">Not set up</Badge>
                      )}
                    </span>
                  ) : undefined
                }
              />
            ))}
          </OptionCardGroup>
          {!selected && (
            <p className="text-sm text-muted-foreground">
              No provider places calls yet. Choose one to set it up.
            </p>
          )}
          {selected && (
            <ProviderForm
              key={selected.id}
              provider={selected}
              readiness={readiness}
              voiceStep={voiceStep}
            />
          )}
        </>
      )}
    </div>
  );
}
