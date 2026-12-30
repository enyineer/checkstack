import type { ProblemNotifyContext } from "@checkstack/problems-backend-api";
import {
  severityImportance,
  type ProblemEvidenceOf,
  type ProblemKeyOf,
  problemMessageStage,
} from "@checkstack/problems-common";
import {
  createWebhookEndpointSubject,
  webhookDeliveryAlertType,
  webhookDeliveryCollapseKey,
  type webhookDeliveryProblem,
} from "@checkstack/integration-webhook-common";

type Key = ProblemKeyOf<typeof webhookDeliveryProblem>;
type Evidence = ProblemEvidenceOf<typeof webhookDeliveryProblem>;

/**
 * The `notifyFollowers` input for one "Webhook deliveries failing" message.
 * Endpoints are not followable, so it is about nothing in particular (followers
 * of everything) and goes to the integration managers by default.
 */
export function buildWebhookProblemDispatch({
  context,
}: {
  context: ProblemNotifyContext<Key, Evidence>;
}) {
  const { message, problem, idempotencyKey, flapSummary, defaultFollowerUserIds } = context;
  const { endpoint } = problem.key;
  const recovered = message === "recovered";
  const title = recovered
    ? `Webhook deliveries work again: ${endpoint}`
    : message === "flapping"
      ? `Webhook deliveries flapping: ${endpoint}`
      : message === "still-open"
        ? `Webhook deliveries still failing: ${endpoint}`
        : problem.title;
  const body = recovered
    ? `Webhook deliveries to **${endpoint}** succeed again.` +
      (flapSummary ? ` They ${flapSummary}.` : "")
    : message === "flapping"
      ? `Webhook deliveries to **${endpoint}** started failing again shortly after recovering. ` +
        "You will hear once they keep working."
      : (problem.summary ?? `Webhook deliveries to **${endpoint}** keep failing.`);
  return {
    alertTypeId: webhookDeliveryAlertType.id,
    stage: problemMessageStage({ message }),
    about: [],
    subjects: [createWebhookEndpointSubject({ id: endpoint, name: endpoint, url: problem.href })],
    title,
    body,
    importance: recovered ? ("info" as const) : severityImportance({ severity: problem.severity }),
    collapseKey: webhookDeliveryCollapseKey(endpoint),
    action: { label: "View problem", url: problem.href },
    idempotencyKey,
    ...(defaultFollowerUserIds.length > 0 ? { defaultFollowerUserIds } : {}),
  };
}
