import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/satellite-common";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { satelliteOfflineProblem } from "@checkstack/satellite-common";
import { FactList, formatDateTime, NoValue } from "@checkstack/ui";

const scope = extensionScope({ plugin: pluginMetadata });

/** "Satellite offline" evidence: which satellite and when it was last heard from. */
export const satelliteOfflineEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: satelliteOfflineProblem,
  component: ({ evidence }) => (
    <FactList
      facts={[
        { label: "Satellite", value: evidence.satelliteName },
        { label: "Region", value: evidence.region },
        {
          label: "Last heartbeat",
          value: evidence.lastHeartbeatAt
            ? formatDateTime(new Date(evidence.lastHeartbeatAt))
            : <NoValue word="Never" />,
        },
      ]}
    />
  ),
});
