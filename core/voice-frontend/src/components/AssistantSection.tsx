import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { VoiceApi, type AssistantSettings } from "@checkstack/voice-common";
import {
  Alert,
  AlertDescription,
  Badge,
  Label,
  LoadingSpinner,
  QueryErrorState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";

/** The "no connection" entry of the picker (a Select cannot hold an empty value). */
export const NO_CONNECTION = "__none__";

/** Which AI connection phone calls speak through, and whether the assistant can run. */
export function AssistantView({
  settings,
  onChange,
  saving,
  canChange,
}: {
  settings: AssistantSettings;
  onChange: (connectionId: string | null) => void;
  saving: boolean;
  canChange: boolean;
}): React.ReactElement {
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        The assistant writes assistant-written sentences just before a call and
        understands spoken answers that the phrases of a listen step do not
        cover. It uses only the connection chosen here, never another one. The
        connection&apos;s spend cap and the per-user tool budget of the AI
        assistant apply to calls too; when either is used up, calls speak their
        fixed texts.
      </p>
      {settings.engineInstalled && (
        <>
          <div className="grid max-w-md gap-1">
            <Label id="vc-assistant-connection-label">
              AI connection for calls
            </Label>
            <Select
              value={settings.connectionId ?? NO_CONNECTION}
              onValueChange={(value) =>
                onChange(value === NO_CONNECTION ? null : value)
              }
              disabled={!canChange || saving}
            >
              <SelectTrigger aria-labelledby="vc-assistant-connection-label">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_CONNECTION}>
                  None (calls speak their fixed texts)
                </SelectItem>
                {settings.connections.map((connection) => (
                  <SelectItem key={connection.id} value={connection.id}>
                    {connection.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="text-sm" aria-live="polite">
            {settings.available ? (
              <Badge>Assistant on</Badge>
            ) : (
              <>
                <Badge variant="outline">Assistant off</Badge>
                {settings.reason && (
                  <span className="ml-2 text-muted-foreground">
                    {settings.reason}
                  </span>
                )}
              </>
            )}
          </div>
        </>
      )}
      {!settings.engineInstalled && (
        <Alert variant="info">
          <AlertDescription>{settings.reason}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

/** Settings section: choose the AI connection voice calls use. */
export function AssistantSection(): React.ReactElement {
  const client = usePluginClient(VoiceApi);
  const status = client.getAssistantSettings.useGatedQuery({}, { gcTime: 0 });
  const save = client.setAssistantSettings.useGatedMutation({
    toast: {
      ok: "AI connection for calls saved",
      fail: "Could not save the AI connection",
    },
  });
  if (status.state === "loading") return <LoadingSpinner />;
  if (status.state === "error") {
    return (
      <QueryErrorState
        error={status.error}
        resource="the assistant settings"
        onRetry={() => void status.refetch()}
      />
    );
  }
  if (status.state === "denied") {
    return (
      <p className="text-sm text-muted-foreground">
        You may not change the assistant settings.
      </p>
    );
  }
  if (status.state !== "ready") return <LoadingSpinner />;
  return (
    <AssistantView
      settings={status.data}
      canChange={save.allowed}
      saving={save.isPending}
      onChange={(connectionId) => save.mutate({ connectionId })}
    />
  );
}
