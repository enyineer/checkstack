import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { QueueApi, queueLagThresholds } from "@checkstack/queue-common";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  SettingsForm,
} from "@checkstack/ui";

/**
 * The queue lag thresholds (Settings > Platform > Queue and cache > Queue,
 * `#field-lag-thresholds`): the pending-job counts at which lag becomes a
 * warning (and opens a Queue lag problem) or critical. Rendered from the
 * `queueLagThresholds` schema; read through `getLagStatus`, written with
 * `updateLagThresholds`.
 */
export function LagThresholdsCard(): React.ReactElement {
  const client = usePluginClient(QueueApi);
  // `gcTime: 0`: the form seeds from this query once.
  const { data } = client.getLagStatus.useQuery(undefined, { gcTime: 0 });
  const save = client.updateLagThresholds.useMutation({
    toast: { ok: "Lag thresholds saved", fail: "Failed to save the lag thresholds" },
  });

  return (
    <Card className="bg-card" id="field-lag-thresholds">
      <CardHeader>
        <CardTitle>Lag thresholds</CardTitle>
        <p className="text-sm text-muted-foreground">
          When this many jobs wait, background work is running late.
        </p>
      </CardHeader>
      <CardContent>
        <SettingsForm
          settings={queueLagThresholds}
          value={data?.thresholds}
          onSave={(value) =>
            save.mutateAsync(queueLagThresholds.schema.parse(value))
          }
          saving={save.isPending}
          saveLabel="Save thresholds"
        />
      </CardContent>
    </Card>
  );
}
