import { defineTriageIssueKind } from "@checkstack/triage-common";
import type { SafeDatabase } from "@checkstack/backend-api";
import { resolveRoute } from "@checkstack/common";
import {
  metricstreamAccess,
  metricstreamResourceTypes,
  metricstreamRoutes,
  type MetricstreamSignalEventType,
  pluginMetadata,
} from "@checkstack/metricstream-common";
import {
  createLinkedStreamTriageSource,
  type LinkedStreamEventMapping,
  type LinkedStreamStatusLike,
  type TriageChangeNotifier,
  type TriageIssueSource,
} from "@checkstack/triage-backend-api";
import * as schema from "./schema";
import { metricStreamSystemLinks } from "./schema";
import { createSystemLinkOperations } from "./api/system-links";

/**
 * The triage issue kind this plugin reports.
 */
export const METRIC_TRIAGE_KIND = defineTriageIssueKind({
  plugin: pluginMetadata,
  id: "metric",
  label: "Metric",
  reason: "Metric alert",
});

/** Stable triage source id (same as the dashboard signal source). */
export const METRICSTREAM_TRIAGE_SOURCE_ID = "metricstream.issues";

/**
 * Signal-worthy event types, mirroring the dashboard filler: a failing scrape
 * is an error, a hit cardinality cap (series dropped) is a warning. The key
 * set is the shared `METRICSTREAM_SIGNAL_EVENT_TYPES` the status query filters
 * on, so the two cannot drift.
 */
export const METRICSTREAM_TRIAGE_EVENTS = {
  scrape_failing: { severity: "error", title: "Metric scrape failing" },
  series_cap: { severity: "warn", title: "Metric series limit reached" },
} satisfies Record<MetricstreamSignalEventType, LinkedStreamEventMapping>;

/** The reads a linked-stream triage source needs (the DB wiring supplies them). */
export interface MetricstreamTriageReaders {
  listLinkedSystemIds: () => Promise<string[]>;
  listLinkedStreamStatuses: (args: {
    systemIds: string[];
  }) => Promise<readonly LinkedStreamStatusLike[]>;
}

/**
 * The metricstream triage source over explicit readers (what the tests drive).
 * Triage gates it on `metricstream.stream.read` per STREAM id.
 */
export function createMetricstreamTriageSourceFromReaders({
  readers,
  notifier,
}: {
  readers: MetricstreamTriageReaders;
  notifier?: TriageChangeNotifier;
}): TriageIssueSource {
  return createLinkedStreamTriageSource({
    sourceId: METRICSTREAM_TRIAGE_SOURCE_ID,
    title: "Metric streams",
    kind: METRIC_TRIAGE_KIND,
    accessRule: metricstreamAccess.read,
    resourceType: metricstreamResourceTypes.stream,
    listLinkedSystemIds: readers.listLinkedSystemIds,
    listLinkedStreamStatuses: readers.listLinkedStreamStatuses,
    events: METRICSTREAM_TRIAGE_EVENTS,
    href: ({ streamId }) =>
      resolveRoute(metricstreamRoutes.routes.detail, { streamId }),
    notifier,
  });
}

/**
 * The metricstream triage source: one issue per linked system of a stream whose
 * newest recent important event is signal-worthy. Reads every linked system
 * from the durable link table, then the existing set-based status query.
 */
export function createMetricstreamTriageSource({
  db,
  notifier,
}: {
  db: SafeDatabase<typeof schema>;
  notifier?: TriageChangeNotifier;
}): TriageIssueSource {
  const links = createSystemLinkOperations({ db });
  return createMetricstreamTriageSourceFromReaders({
    readers: {
      listLinkedSystemIds: async () => {
        const rows = await db
          .selectDistinct({ systemId: metricStreamSystemLinks.systemId })
          .from(metricStreamSystemLinks);
        return rows.map((r) => r.systemId);
      },
      listLinkedStreamStatuses: async ({ systemIds }) => {
        const { matches } = await links.listLinkedStreamStatuses({ systemIds });
        return matches;
      },
    },
    notifier,
  });
}
