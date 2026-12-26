import { defineMessages } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Translatable sentences of the "Webhook deliveries failing" problem story.
 * Keys are `integration-webhook.<name>`; `{name}` placeholders are filled from
 * the stored params.
 */
export const webhookProblemMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    headline: "Webhook deliveries to “{endpoint}” failed {times} in a row",
    headlineRecovered: "Webhook deliveries to “{endpoint}” work again",
    symptom: "Deliveries are failing",
    symptomRecovered: "Deliveries are succeeding",
    itemEndpoint: "{endpoint}",
    itemContext: "Sent by an automation step",
    factFailedInARow: "Failed in a row",
    factLastResponse: "Last response",
    factLastError: "Last error",
    linkOpenRun: "Open last failed run",
  },
});
