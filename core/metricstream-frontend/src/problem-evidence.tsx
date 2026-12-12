import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { EvidenceFacts } from "@checkstack/problems-frontend";
import { metricScrapeFailingProblem } from "@checkstack/metricstream-common";

/** "Metric scrape failing" evidence: which scrape target, how often, and why. */
export const metricScrapeFailingEvidence = defineProblemEvidenceRenderer(
  metricScrapeFailingProblem,
  ({ evidence }) => (
    <EvidenceFacts
      facts={[
        { label: "Scrape target", value: evidence.sourceName },
        { label: "Failures in a row", value: evidence.consecutiveFailures },
        evidence.lastError !== null && {
          label: "Last error",
          value: <code className="text-xs">{evidence.lastError}</code>,
        },
      ]}
    />
  ),
);
