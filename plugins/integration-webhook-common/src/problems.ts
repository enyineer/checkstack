import { Versioned } from "@checkstack/common";
import { z } from "zod";
import { integrationAccess } from "@checkstack/integration-common";
import { defineProblemKind } from "@checkstack/problems-common";
import {
  createAlertTypeFactory,
  createCollapseKeyBuilder,
  createSubjectKindBuilder,
} from "@checkstack/notification-common";
import { pluginMetadata } from "./plugin-metadata";

/** Consecutive failed deliveries to one endpoint that open the problem. */
export const WEBHOOK_FAILURE_THRESHOLD = 3;

/**
 * The part of a webhook URL a problem is keyed on: scheme, host and port.
 * Paths and queries are left out on purpose: they may carry tokens (Slack-style
 * hook URLs) or ids templated per run, which would leak secrets into a key and
 * split one outage into many problems. Returns null for an unparsable URL.
 */
export function webhookEndpointOf({ url }: { url: string }): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * "Webhook deliveries failing": the `Send webhook` automation step failed
 * {@link WEBHOOK_FAILURE_THRESHOLD} deliveries in a row to one endpoint
 * (non-2xx, timeout or connection error). It recovers after the next
 * successful delivery. Endpoints are shared by many automations and belong to
 * no system, so this is an admin problem: readers of it are the integration
 * managers, and they receive it without a follow.
 */
export const webhookDeliveryProblem = defineProblemKind({
  plugin: pluginMetadata,
  localId: "delivery-failing",
  label: "Webhook deliveries failing",
  description: "Webhook deliveries to an endpoint keep failing.",
  icon: "Webhook",
  key: new Versioned({ version: 1, schema: z.object({
    /** URL origin only (scheme, host, port). */
    endpoint: z.string(),
  }) }),
  evidence: new Versioned({ version: 1, schema: z.object({
    endpoint: z.string(),
    /** HTTP status of the last failed attempt, null for a network error or timeout. */
    lastStatus: z.number().int().nullable(),
    /** Failed deliveries in a row. */
    consecutiveFailures: z.number().int(),
    /** The last error, truncated and with credentials removed. */
    lastError: z.string().nullable(),
    /** The automation and run of the last failed delivery. */
    automationId: z.string().nullable(),
    runId: z.string().nullable(),
  }) }),
  gate: { by: "rule", rule: integrationAccess.manage },
  gateId: (key) => key.endpoint,
  recovery: { defaultMs: 5 * 60_000 },
  defaultFollowers: "gate-rule-holders",
});

/** Names the endpoint a notification is about (digests and chat cards). */
export const createWebhookEndpointSubject = createSubjectKindBuilder(pluginMetadata, "endpoint");

/** Thread notifications of one endpoint. */
export const webhookDeliveryCollapseKey = createCollapseKeyBuilder(pluginMetadata, "delivery");

const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

/**
 * Alert type of webhook delivery problems. It is about no followable resource
 * (endpoints are not followable), so it reaches followers of "everything" and
 * the integration managers by default.
 */
export const webhookDeliveryAlertType = defineAlertType({
  localId: "delivery",
  about: [],
  display: {
    title: "Webhook deliveries",
    description: "Webhook deliveries to an endpoint keep failing, and when they work again.",
    iconName: "Webhook",
  },
});
