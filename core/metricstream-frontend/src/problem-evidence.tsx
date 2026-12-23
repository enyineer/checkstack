import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/metricstream-common";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { FactList } from "@checkstack/ui";
import { metricScrapeFailingProblem } from "@checkstack/metricstream-common";

const scope = extensionScope({ plugin: pluginMetadata });

/** "Metric scrape failing" evidence: which scrape target, how often, and why. */
export const metricScrapeFailingEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: metricScrapeFailingProblem,
  component: ({ evidence }) => (
    <FactList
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
});
