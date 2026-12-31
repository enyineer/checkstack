import { createFrontendPlugin } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/integration-webhook-common";
import { webhookDeliveryEvidence } from "./problem-evidence";

/** The webhook provider's UI: the evidence of its "Webhook deliveries failing" problems. */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [webhookDeliveryEvidence],
});
