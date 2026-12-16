import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { logErrorSpikeProblem } from "@checkstack/logstream-common";
import { FactList, formatDateTime } from "@checkstack/ui";

/** "Log error spike" evidence: the spiking minute against the stream's usual rate. */
export const logErrorSpikeEvidence = defineProblemEvidenceRenderer(
  logErrorSpikeProblem,
  ({ evidence }) => (
    <FactList
      facts={[
        { label: "Stream", value: evidence.streamName },
        { label: "Minute", value: formatDateTime(new Date(evidence.minuteStart)) },
        { label: "Error lines", value: evidence.errorFatalCount },
        { label: "Spike bar", value: evidence.threshold },
        { label: "Usual per minute", value: evidence.trailingAvgPerMinute },
      ]}
    />
  ),
);
