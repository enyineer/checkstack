import { CHANGES_SAVED } from "@checkstack/common";
import React from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { QueueApi, queueLagThresholds } from "@checkstack/queue-common";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  SettingsForm,
} from "@checkstack/ui";

/**
 * When Checkstack says that too many jobs wait (Settings > Queue and cache >
 * Queue, `#field-lag-thresholds`). Rendered from the `queueLagThresholds`
 * schema; read through `getLagStatus`, written with `updateLagThresholds`.
 */
export function WaitingJobsCard(): React.ReactElement {
  const client = usePluginClient(QueueApi);
  // `gcTime: 0`: the form seeds from this query once.
  // `readyData`: the form's prefill only (it falls back to the schema defaults).
  const data = readyData(client.getLagStatus.useGatedQuery(undefined, { gcTime: 0 }));
  const save = client.updateLagThresholds.useMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the warning numbers" },
  });

  return (
    <Card className="bg-card" id="field-lag-thresholds">
      <CardHeader>
        <CardTitle>Waiting jobs</CardTitle>
        <CardDescription>
          Many waiting jobs mean that checks and alerts run late. Choose when you want to hear about
          it.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <SettingsForm
          settings={queueLagThresholds}
          value={data?.thresholds}
          onSave={(value) =>
            save.mutateAsync(value)
          }
          pending={save.isPending}
        />
      </CardContent>
    </Card>
  );
}
