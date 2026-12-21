import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  VoiceApi,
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
  LoadingSpinner,
  QueryErrorState,
  type JsonSchema,
} from "@checkstack/ui";
import {
  activationBlockReason,
  useVoiceRequirement,
} from "./SpeechRequirementStep";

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
    { gcTime: 0 },
  );
  const [value, setValue] = React.useState<Record<string, unknown>>();
  const save = client.setProviderConfig.useGatedMutation({
    toast: {
      ok: "Provider settings saved",
      fail: "Failed to save the provider settings",
    },
  });
  const activate = client.setActiveProvider.useGatedMutation({
    toast: {
      ok: `${provider.displayName} places calls now`,
      fail: "Failed to choose the provider",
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
  const properties = (schema.properties ?? {}) as Record<
    string,
    { "x-secret"?: boolean }
  >;
  // Only a secret that is actually stored may be left empty to keep it: on a
  // fresh provider an empty secret is simply not filled in yet.
  const secretFields = view.data.storedSecretFields.filter(
    (name) => properties[name]?.["x-secret"] === true,
  );
  const current =
    value ?? (view.data.config as Record<string, unknown> | undefined) ?? {};
  const hasFields = Object.keys(properties).length > 0;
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
          onChange={setValue}
          keepExistingSecretFields={secretFields}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          This provider has no settings.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={save.isPending || !save.allowed || value === undefined}
          onClick={() =>
            save.mutate({ providerId: provider.id, config: current })
          }
        >
          {save.isPending ? "Saving..." : "Save settings"}
        </Button>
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
            : provider.usesPlatformSpeech
              ? "Step 2: Use this provider"
              : "Use this provider"}
        </Button>
      </div>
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

/** The voice provider settings: which provider places calls and its credentials. */
export function ProviderSection(): React.ReactElement {
  const client = usePluginClient(VoiceApi);
  const providers = client.listProviders.useGatedQuery({}, { gcTime: 0 });
  const status = client.getVoiceStatus.useGatedQuery();
  const [selectedId, setSelectedId] = React.useState<string>();
  const { readiness, step: voiceStep } = useVoiceRequirement();

  if (providers.state === "loading") return <LoadingSpinner />;
  if (providers.state === "error") {
    return (
      <QueryErrorState
        error={providers.error}
        resource="the voice providers"
        onRetry={() => void providers.refetch()}
      />
    );
  }
  if (providers.state === "denied")
    return (
      <p className="text-sm text-muted-foreground">
        You may not see the voice providers.
      </p>
    );
  if (providers.state !== "ready") return <LoadingSpinner />;
  const list = providers.data.providers;
  const selected =
    list.find((p) => p.id === selectedId) ??
    list.find((p) => p.active) ??
    list[0];
  const tts = status.state === "ready" ? status.data.tts : undefined;
  const statusFailed = status.state === "error";

  return (
    <div className="space-y-4">
      {statusFailed && (
        <Alert variant="warning">
          <AlertTitle>Could not check the speech engine</AlertTitle>
          <AlertDescription>
            The status of the text-to-speech engine could not be read.
          </AlertDescription>
        </Alert>
      )}
      {tts && !tts.available && (
        <Alert variant="error">
          <AlertTitle>No speech engine</AlertTitle>
          <AlertDescription>
            {tts.reason ?? "No text-to-speech engine is available."} Calls
            cannot be placed until one is.
          </AlertDescription>
        </Alert>
      )}
      {list.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No voice provider is installed. Install a provider plugin (SIP or
          Twilio) to place calls.
        </p>
      ) : (
        <>
          <ul className="flex flex-wrap gap-2" aria-label="Voice providers">
            {list.map((provider) => (
              <li key={provider.id}>
                <Button
                  variant={
                    provider.id === selected?.id ? "primary" : "secondary"
                  }
                  size="sm"
                  aria-pressed={provider.id === selected?.id}
                  onClick={() => setSelectedId(provider.id)}
                >
                  {provider.displayName}
                  {provider.active && (
                    <Badge variant="outline" className="ml-2">
                      Active
                    </Badge>
                  )}
                  {!provider.configured && (
                    <Badge variant="outline" className="ml-2">
                      Not set up
                    </Badge>
                  )}
                </Button>
              </li>
            ))}
          </ul>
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
