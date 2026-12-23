import { CHANGES_SAVED } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import { StreamSettingsSchemaForm } from "@checkstack/telemetry-frontend";
import {
  LogstreamApi,
  LogStreamConfigInputSchema,
  LOG_STREAM_SETTINGS_CONFIG_KEYS,
  logStreamSettingsForm,
  type LogStream,
} from "@checkstack/logstream-common";

export interface StreamSettingsFormProps {
  stream: LogStream;
  /** False for read-only viewers: inputs disabled, no save. */
  canManage: boolean;
}

/**
 * Log stream settings: name, description, environment and the tiered-storage
 * policy (sampling, caps, pattern mining, retention), rendered from
 * `logStreamSettingsForm` (the same schema the API validates).
 */
export function StreamSettingsForm({ stream, canManage }: StreamSettingsFormProps) {
  const client = usePluginClient(LogstreamApi);
  const updateMutation = client.updateStream.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the settings" },
    gateInput: { id: stream.id },
  });

  return (
    <StreamSettingsSchemaForm
      form={logStreamSettingsForm}
      configInputSchema={LogStreamConfigInputSchema}
      stream={stream}
      configKeys={LOG_STREAM_SETTINGS_CONFIG_KEYS}
      canManage={canManage}
      onSave={(body) => updateMutation.mutateAsync({ id: stream.id, body })}
    />
  );
}
