import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { automationRoutes } from "@checkstack/automation-common";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { EvidenceFacts } from "@checkstack/problems-frontend";
import { webhookDeliveryProblem } from "@checkstack/integration-webhook-common";

/** "Webhook deliveries failing" evidence: the endpoint, the streak and the last error. */
export const webhookDeliveryEvidence = defineProblemEvidenceRenderer(
  webhookDeliveryProblem,
  ({ evidence }) => (
    <EvidenceFacts
      facts={[
        { label: "Endpoint", value: evidence.endpoint },
        { label: "Failed in a row", value: String(evidence.consecutiveFailures) },
        {
          label: "Last status",
          value: evidence.lastStatus === null ? "No response" : String(evidence.lastStatus),
        },
        evidence.lastError !== null && { label: "Last error", value: evidence.lastError },
        evidence.automationId !== null &&
          evidence.runId !== null && {
            label: "Last failed run",
            value: (
              <Link
                className="underline"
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
);
