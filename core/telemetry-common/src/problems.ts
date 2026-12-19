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
import { telemetrySourceResource } from "./access";
import { telemetryRoutes } from "./routes";

/** Consecutive failed runs before a source counts as failing. */
export const TELEMETRY_SOURCE_FAILING_THRESHOLD = 3;

/** Recovery time of a source without its own pull interval. */
export const TELEMETRY_SOURCE_DEFAULT_RECOVERY_MS = 5 * 60_000;

/**
 * "Telemetry source failing": a source's pulls, listener or derive runs failed
 * {@link TELEMETRY_SOURCE_FAILING_THRESHOLD} times in a row, so no data is
 * coming in from it. Recovers at its first successful run (after one pull
 * interval of quiet). Sources belong to no system or environment; readers of
 * the source see it, global source readers hear about it without a follow.
 */
export const telemetrySourceFailingProblem = defineProblemKind({
  plugin: pluginMetadata,
  localId: "source-failing",
  label: "Telemetry source failing",
  description: "A telemetry source failed several runs in a row, so no data comes in from it.",
  icon: "Radio",
  key: new Versioned({ version: 1, schema: z.object({ sourceId: z.string() }) }),
  evidence: new Versioned({ version: 1, schema: z.object({
    sourceName: z.string(),
    sourceTypeId: z.string(),
    consecutiveFailures: z.number().int(),
    lastError: z.string().nullable(),
  }) }),
  gate: {
    by: "resource",
    resourceType: telemetrySourceResource.type,
    rule: telemetrySourceResource.rules.read,
  },
  gateId: (key) => key.sourceId,
  recovery: { defaultMs: TELEMETRY_SOURCE_DEFAULT_RECOVERY_MS },
  defaultFollowers: "gate-rule-holders",
});

/** A telemetry source as a followable notification resource. */
export interface TelemetrySourceFollowResource {
  sourceId: string;
  sourceName: string;
}

/** Telemetry sources as a follow target (the "Source health" alerts are about one). */
export const telemetrySourceTarget = defineNotificationTarget({
  pluginMetadata,
  localId: "source",
  resourceKind: "telemetry-source",
  keyOf: ({ sourceId }: TelemetrySourceFollowResource) => sourceId,
  labelOf: ({ sourceName }) => sourceName,
  linkOf: () => resolveRoute(telemetryRoutes.routes.sources),
});

const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

export const telemetrySourceHealthAlertType = defineAlertType({
  localId: "source-health",
  about: [telemetrySourceTarget],
  display: {
    title: "Telemetry source health",
    description: "A telemetry source failing and recovering.",
    iconName: "Radio",
  },
});

/** Names the source a notification is about (digests, chat cards). */
export const createTelemetrySourceSubject = createSubjectKindBuilder(pluginMetadata, "source");

/** One thread per source. */
export const telemetrySourceCollapseKey = createCollapseKeyBuilder(pluginMetadata, "source");
