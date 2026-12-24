import { registryEntryName } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { QueueApi } from "@checkstack/queue-common";
import { JobsCard } from "./JobsCard";
import { QueueConfigTab } from "./QueueConfigTab";
import { QueueStatusCard } from "./QueueStatusCard";
import { QueueTipsCard } from "./QueueTipsCard";
import { WaitingJobsCard } from "./WaitingJobsCard";
import { MISSING_QUEUE, queueNotice } from "./queueWording.logic";
import { useQueueLag } from "./useQueueLag";

const REFRESH_INTERVAL_MS = 5000;

/** Settings > Queue and cache > Queue: how it is doing, its jobs, its settings. */
export const QueueSection = ({ canUpdate }: { canUpdate: boolean }) => {
  const client = usePluginClient(QueueApi);
  const statsRead = client.getStats.useGatedQuery(undefined, {
    refetchInterval: REFRESH_INTERVAL_MS,
  });
  const plugins = readyData(client.getPlugins.useGatedQuery());
  // `gcTime: 0` like the form below, which seeds from the same query once.
  const configuration = readyData(
    client.getConfiguration.useGatedQuery(undefined, { gcTime: 0 }),
  );
  const { severity } = useQueueLag();
  return (
    <div id="section-queue" className="space-y-6">
      <QueueStatusCard
        backendName={
          configuration === undefined || plugins === undefined
            ? undefined
            : registryEntryName({
                id: configuration.pluginId,
                entries: plugins,
                missing: MISSING_QUEUE,
              })
        }
        stats={readyData(statsRead)}
        severity={severity}
        notice={queueNotice({
          capabilities: plugins?.find((plugin) => plugin.id === configuration?.pluginId)
            ?.capabilities,
          unavailableReason:
            configuration?.status === "unavailable"
              ? (configuration.unavailableReason ?? "The plugin is not installed.")
              : undefined,
        })}
        error={statsRead.state === "error" ? statsRead.error : undefined}
        onRetry={() => void statsRead.refetch()}
      />
      <JobsCard />
      <QueueConfigTab canUpdate={canUpdate} />
      {canUpdate && <WaitingJobsCard />}
      <QueueTipsCard />
    </div>
  );
};
