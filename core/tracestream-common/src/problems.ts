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
import { tracestreamResource } from "./access";

/** Evidence of a trace error spike: the burst minute and the bar it crossed. */
export const TraceErrorSpikeEvidenceSchema = z.object({
  streamName: z.string(),
  /** Error spans in the spiking minute. */
  errorSpanCount: z.number(),
  /** The bar it crossed: max(absolute floor, multiplier x trailing average). */
  threshold: z.number(),
  trailingAvgPerMinute: z.number(),
  /** Start of the spiking minute (ISO). */
  minuteStart: z.string(),
});

/**
 * "Trace error spike": a trace stream recorded far more error spans in one
 * minute than its trailing average. Spikes are only ever reported `bad`, so
 * the problem closes once no spike was seen for 15 min (`clear: "quiet"`).
 * Gated on the stream (a stream links to many systems).
 */
export const traceErrorSpikeProblem = defineProblemKind({
  plugin: pluginMetadata,
  localId: "error-spike",
  label: "Trace error spike",
  description: "A trace stream recorded far more error spans in one minute than usual.",
  icon: "Waypoints",
  key: new Versioned({ version: 1, schema: z.object({ streamId: z.string(), environmentId: z.string().nullable() }) }),
  evidence: new Versioned({ version: 1, schema: TraceErrorSpikeEvidenceSchema }),
  gate: {
    by: "resource",
    resourceType: tracestreamResource.type,
    rule: tracestreamResource.rules.read,
  },
  gateId: (key) => key.streamId,
  recovery: { defaultMs: 15 * 60_000, clear: "quiet" },
});

const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

/**
 * Alerts about trace streams (error spikes), delivered to followers of the
 * systems the stream is linked to.
 */
export const tracestreamAlertType = defineAlertType({
  localId: "stream-alerts",
  about: [catalogSystemTarget],
  display: {
    title: "Trace stream alerts",
    description: "Error spikes in trace streams linked to a system.",
    iconName: "Waypoints",
  },
});

/** Collapse key of a stream's problem thread (per stream and environment). */
export const tracestreamProblemCollapseKey = createCollapseKeyBuilder(pluginMetadata, "problem");

/** Names the trace stream a problem notification is about. */
export const createTraceStreamSubject = createSubjectKindBuilder(pluginMetadata, "stream");
