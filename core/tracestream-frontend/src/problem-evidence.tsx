import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { EvidenceFacts } from "@checkstack/problems-frontend";
import { traceErrorSpikeProblem } from "@checkstack/tracestream-common";
import { formatDateTime } from "@checkstack/ui";

/** "Trace error spike" evidence: the spiking minute against the stream's usual rate. */
export const traceErrorSpikeEvidence = defineProblemEvidenceRenderer(
  traceErrorSpikeProblem,
  ({ evidence }) => (
    <EvidenceFacts
      facts={[
        { label: "Stream", value: evidence.streamName },
        { label: "Minute", value: formatDateTime(new Date(evidence.minuteStart)) },
        { label: "Error spans", value: evidence.errorSpanCount },
        { label: "Spike bar", value: evidence.threshold },
        { label: "Usual per minute", value: evidence.trailingAvgPerMinute },
      ]}
    />
  ),
);
