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
import { metricstreamResource } from "./access";

/** Evidence of a failing scrape target. */
export const MetricScrapeFailingEvidenceSchema = z.object({
  sourceId: z.string(),
  sourceName: z.string(),
  /** Consecutive failed scrapes when this was recorded. */
  consecutiveFailures: z.number().int(),
  /** The last scrape error (truncated); null once it scrapes again. */
  lastError: z.string().nullable(),
});

/**
 * "Metric scrape failing": a Prometheus scrape target bound to a metric
 * stream failed three or more times in a row, so the
 * stream is blind. Opens at the threshold, recovers on the first successful
 * scrape (edge), closes 5 minutes later. Gated on the stream.
 */
export const metricScrapeFailingProblem = defineProblemKind({
  plugin: pluginMetadata,
  localId: "scrape-failing",
  label: "Metric scrape failing",
  description: "A scrape target of a metric stream keeps failing, so the stream gets no data.",
  icon: "ChartNoAxesColumn",
  key: new Versioned({ version: 1, schema: z.object({
    streamId: z.string(),
    sourceId: z.string(),
    environmentId: z.string().nullable(),
  }) }),
  evidence: new Versioned({ version: 1, schema: MetricScrapeFailingEvidenceSchema }),
  gate: {
    by: "resource",
    resourceType: metricstreamResource.type,
    rule: metricstreamResource.rules.read,
  },
  gateId: (key) => key.streamId,
  recovery: { defaultMs: 5 * 60_000 },
});

const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

/**
 * Alerts about metric streams (failing scrapes), delivered to followers of
 * the systems the stream is linked to.
 */
export const metricstreamAlertType = defineAlertType({
  localId: "stream-alerts",
  about: [catalogSystemTarget],
  display: {
    title: "Metric stream alerts",
    description: "Failing scrape targets of metric streams linked to a system.",
    iconName: "ChartNoAxesColumn",
  },
});

/** Collapse key of a stream's problem thread (per stream and source). */
export const metricstreamProblemCollapseKey = createCollapseKeyBuilder(pluginMetadata, "problem");

/** Names the metric stream a problem notification is about. */
export const createMetricStreamSubject = createSubjectKindBuilder(pluginMetadata, "stream");
