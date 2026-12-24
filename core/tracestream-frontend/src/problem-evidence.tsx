import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/tracestream-common";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { traceErrorSpikeProblem } from "@checkstack/tracestream-common";
import { FactList, formatDateTime } from "@checkstack/ui";

const scope = extensionScope({ plugin: pluginMetadata });

/** "Trace error spike" evidence: the spiking minute against the stream's usual rate. */
export const traceErrorSpikeEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: traceErrorSpikeProblem,
  component: ({ evidence }) => (
    <FactList
      facts={[
        { label: "Stream", value: evidence.streamName },
        {
          label: "Minute",
          value: formatDateTime(new Date(evidence.minuteStart)),
        },
        { label: "Failed steps", value: evidence.errorSpanCount },
        { label: "Spike bar", value: evidence.threshold },
        { label: "Usual per minute", value: evidence.trailingAvgPerMinute },
      ]}
    />
  ),
});
