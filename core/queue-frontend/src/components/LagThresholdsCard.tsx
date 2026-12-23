import { CHANGES_SAVED } from "@checkstack/common";
import React from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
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
  // `readyData`: the form's prefill only (it falls back to the schema defaults).
  const data = readyData(client.getLagStatus.useGatedQuery(undefined, { gcTime: 0 }));
  const save = client.updateLagThresholds.useMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the lag thresholds" },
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
            save.mutateAsync(value)
          }
          pending={save.isPending}
          saveLabel="Save thresholds"
        />
      </CardContent>
    </Card>
  );
}
