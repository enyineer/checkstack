import { Versioned } from "@checkstack/common";
import { z } from "zod";
import { catalogSystemTarget } from "@checkstack/catalog-common";
import {
  createAlertTypeFactory,
  createCollapseKeyBuilder,
  createSubjectKindBuilder,
} from "@checkstack/notification-common";
import { defineProblemKind } from "@checkstack/problems-common";
import { pluginMetadata } from "./plugin-metadata";
import { logstreamResource } from "./access";

/** Evidence of a log error spike: the burst minute and the bar it crossed. */
export const LogErrorSpikeEvidenceSchema = z.object({
  streamName: z.string(),
  /** Error and fatal lines in the spiking minute. */
  errorFatalCount: z.number(),
  /** The bar it crossed: max(absolute floor, multiplier x trailing average). */
  threshold: z.number(),
  trailingAvgPerMinute: z.number(),
  /** Start of the spiking minute (ISO). */
  minuteStart: z.string(),
});

/**
 * "Log error spike": a log stream logged far more error lines in one minute
 * than its trailing average. Spikes are only ever reported `bad`, so the
 * problem closes once no spike was seen for its recovery time (15 min,
 * `clear: "quiet"`). A stream belongs to no single system (it links to many),
 * so the problem is gated on the stream itself: whoever can read the stream
 * (a global rule or a team grant inherited from a linked system) sees it.
 */
export const logErrorSpikeProblem = defineProblemKind({
  plugin: pluginMetadata,
  localId: "error-spike",
  label: "Log error spike",
  description: "A log stream logged far more errors in one minute than usual.",
  icon: "ScrollText",
  key: new Versioned({ version: 1, schema: z.object({ streamId: z.string(), environmentId: z.string().nullable() }) }),
  evidence: new Versioned({ version: 1, schema: LogErrorSpikeEvidenceSchema }),
  gate: {
    by: "resource",
    resourceType: logstreamResource.type,
    rule: logstreamResource.rules.read,
  },
  gateId: (key) => key.streamId,
  recovery: { defaultMs: 15 * 60_000, clear: "quiet" },
});

const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

/**
 * Alerts about log streams (error spikes), delivered to followers of the
 * systems the stream is linked to.
 */
export const logstreamAlertType = defineAlertType({
  localId: "stream-alerts",
  about: [catalogSystemTarget],
  display: {
    title: "Log stream alerts",
    description: "Error spikes in log streams linked to a system.",
    iconName: "ScrollText",
  },
});

/** Collapse key of a stream's problem thread (per stream and environment). */
export const logstreamProblemCollapseKey = createCollapseKeyBuilder(pluginMetadata, "problem");

/** Names the log stream a problem notification is about (a chip in-app, a field in chat). */
export const createLogStreamSubject = createSubjectKindBuilder(pluginMetadata, "stream");

