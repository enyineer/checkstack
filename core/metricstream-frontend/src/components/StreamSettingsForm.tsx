import { CHANGES_SAVED } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import { StreamSettingsSchemaForm } from "@checkstack/telemetry-frontend";
import {
  MetricstreamApi,
  MetricStreamConfigInputSchema,
  METRIC_STREAM_SETTINGS_CONFIG_KEYS,
  metricStreamSettingsForm,
  type MetricStream,
} from "@checkstack/metricstream-common";

export interface StreamSettingsFormProps {
  stream: MetricStream;
  /** False for read-only viewers: inputs disabled, no save. */
  canManage: boolean;
}

/**
 * Metric stream settings: name, description, environment and the cardinality,
 * rate and retention policy, rendered from `metricStreamSettingsForm` (the
 * same schema the API validates).
 */
export function StreamSettingsForm({ stream, canManage }: StreamSettingsFormProps) {
  const client = usePluginClient(MetricstreamApi);
  const updateMutation = client.updateStream.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the settings" },
    gateInput: { id: stream.id },
  });

  return (
    <StreamSettingsSchemaForm
      form={metricStreamSettingsForm}
      configInputSchema={MetricStreamConfigInputSchema}
      stream={stream}
      configKeys={METRIC_STREAM_SETTINGS_CONFIG_KEYS}
      canManage={canManage}
      onSave={(body) => updateMutation.mutateAsync({ id: stream.id, body })}
    />
  );
}
