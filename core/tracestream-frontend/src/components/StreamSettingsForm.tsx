import { CHANGES_SAVED } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import { StreamSettingsSchemaForm } from "@checkstack/telemetry-frontend";
import {
  TracestreamApi,
  TraceStreamConfigInputSchema,
  TRACE_STREAM_SETTINGS_CONFIG_KEYS,
  traceStreamSettingsForm,
  type TraceStream,
} from "@checkstack/tracestream-common";

export interface StreamSettingsFormProps {
  stream: TraceStream;
  /** False for read-only viewers: inputs disabled, no save. */
  canManage: boolean;
}

/**
 * Trace stream settings: name, description, environment and the sampling,
 * cardinality and tiered retention policy, rendered from
 * `traceStreamSettingsForm` (the same schema the API validates). The sampling
 * policy renders through its own field kind (`SamplingPolicyField`).
 */
export function StreamSettingsForm({ stream, canManage }: StreamSettingsFormProps) {
  const client = usePluginClient(TracestreamApi);
  const updateMutation = client.updateStream.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the settings" },
    gateInput: { id: stream.id },
  });

  return (
    <StreamSettingsSchemaForm
      form={traceStreamSettingsForm}
      configInputSchema={TraceStreamConfigInputSchema}
      stream={stream}
      configKeys={TRACE_STREAM_SETTINGS_CONFIG_KEYS}
      canManage={canManage}
      onSave={(body) => updateMutation.mutateAsync({ id: stream.id, body })}
    />
  );
}
