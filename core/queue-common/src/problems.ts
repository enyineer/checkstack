import { z } from "zod";
import { resolveRoute, Versioned } from "@checkstack/common";
import {
  createAlertTypeFactory,
  createCollapseKeyBuilder,
  createSubjectKindBuilder,
  defineNotificationTarget,
} from "@checkstack/notification-common";
import { defineProblemKind } from "@checkstack/problems-common";
import { pluginMetadata } from "./plugin-metadata";
import { queueAccess } from "./access";
import { queueRoutes } from "./routes";
import { LagSeveritySchema } from "./schemas";

/** The one queue scope there is today: the platform's job queue as a whole. */
export const QUEUE_PLATFORM_SCOPE = "platform";

/**
 * "Queue lag": more jobs are waiting than the warning threshold, so every
 * check, sync and automation is delayed. Checked once a minute; recovers after
 * 5 minutes below the warning threshold. Admin-only: queue settings readers see
 * it and hear about it without a follow.
 */
export const queueLagProblem = defineProblemKind({
  plugin: pluginMetadata,
  localId: "lag",
  label: "Queue lag",
  description: "More jobs are waiting than the queue lag threshold, so work runs late.",
  icon: "Hourglass",
  key: new Versioned({ version: 1, schema: z.object({ scope: z.literal(QUEUE_PLATFORM_SCOPE) }) }),
  evidence: new Versioned({ version: 1, schema: z.object({
    pending: z.number().int(),
    lagSeverity: LagSeveritySchema,
    warningThreshold: z.number().int(),
    criticalThreshold: z.number().int(),
  }) }),
  gate: { by: "rule", rule: queueAccess.settings.read },
  gateId: (key) => key.scope,
  recovery: { defaultMs: 5 * 60_000 },
  defaultFollowers: "gate-rule-holders",
});

/** The job queue as a followable notification resource. */
export interface QueueFollowResource {
  scope: string;
  label: string;
}

/** The platform job queue as a follow target. */
export const queueTarget = defineNotificationTarget({
  pluginMetadata,
  localId: "queue",
  resourceKind: "queue",
  keyOf: ({ scope }: QueueFollowResource) => scope,
  labelOf: ({ label }) => label,
  linkOf: () => resolveRoute(queueRoutes.routes.settings),
});

const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

export const queueLagAlertType = defineAlertType({
  localId: "lag",
  about: [queueTarget],
  display: {
    title: "Queue lag",
    description: "The job queue falling behind and catching up.",
    iconName: "Hourglass",
  },
});

/** Names the queue a notification is about. */
export const createQueueSubject = createSubjectKindBuilder(pluginMetadata, "queue");

/** One thread for the queue's lag. */
export const queueLagCollapseKey = createCollapseKeyBuilder(pluginMetadata, "lag");
