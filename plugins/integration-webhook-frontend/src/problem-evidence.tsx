import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/integration-webhook-common";
import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { automationRoutes } from "@checkstack/automation-common";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { FactList, standaloneLinkClass } from "@checkstack/ui";
import { webhookDeliveryProblem } from "@checkstack/integration-webhook-common";

const scope = extensionScope({ plugin: pluginMetadata });

/** "Webhook deliveries failing" evidence: the endpoint, the streak and the last error. */
export const webhookDeliveryEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: webhookDeliveryProblem,
  component: ({ evidence }) => (
    <FactList
      facts={[
        { label: "Endpoint", value: evidence.endpoint },
        {
          label: "Failed in a row",
          value: String(evidence.consecutiveFailures),
        },
        {
          label: "Last status",
          value:
            evidence.lastStatus === null
              ? "No response"
              : String(evidence.lastStatus),
        },
        evidence.lastError !== null && {
          label: "Last error",
          value: evidence.lastError,
        },
        evidence.automationId !== null &&
          evidence.runId !== null && {
            label: "Last failed run",
            value: (
              <Link
                className={standaloneLinkClass}
                to={resolveRoute(automationRoutes.routes.runDetail, {
                  automationId: evidence.automationId,
                  runId: evidence.runId,
                })}
              >
                View run
              </Link>
            ),
          },
      ]}
    />
  ),
});
