import { defineTriageIssueKind } from "@checkstack/triage-common";
import type { SafeDatabase } from "@checkstack/backend-api";
import { resolveRoute } from "@checkstack/common";
import {
  tracestreamAccess,
  tracestreamResourceTypes,
  tracestreamRoutes,
  type TracestreamSignalEventType,
  pluginMetadata,
} from "@checkstack/tracestream-common";
import {
  createLinkedStreamTriageSource,
  type LinkedStreamEventMapping,
  type LinkedStreamStatusLike,
  type TriageChangeNotifier,
  type TriageIssueSource,
} from "@checkstack/triage-backend-api";
import * as schema from "./schema";
import { traceStreamSystemLinks } from "./schema";
import { createSystemLinkStore } from "./storage/postgres/system-links";

/**
 * The triage issue kind this plugin reports.
 */
export const TRACE_TRIAGE_KIND = defineTriageIssueKind({
  plugin: pluginMetadata,
  id: "trace",
  label: "Trace",
  reason: "Trace alert",
});

/** Stable triage source id (same as the dashboard signal source). */
export const TRACESTREAM_TRIAGE_SOURCE_ID = "tracestream.issues";

/** Look-back window for a stream's newest important event (as the dashboard). */
const LINKED_STATUS_WINDOW_MS = 24 * 3_600_000;

/**
 * Signal-worthy event types, mirroring the dashboard filler: an error spike is
 * degraded (warn). The key set is the shared `TRACESTREAM_SIGNAL_EVENT_TYPES`.
 */
export const TRACESTREAM_TRIAGE_EVENTS = {
  error_spike: { severity: "warn", title: "Trace error spike" },
} satisfies Record<TracestreamSignalEventType, LinkedStreamEventMapping>;

/** The reads a linked-stream triage source needs (the DB wiring supplies them). */
export interface TracestreamTriageReaders {
  listLinkedSystemIds: () => Promise<string[]>;
  listLinkedStreamStatuses: (args: {
    systemIds: string[];
  }) => Promise<readonly LinkedStreamStatusLike[]>;
}

/**
 * The tracestream triage source over explicit readers (what the tests drive).
 * Triage gates it on `tracestream.stream.read` per STREAM id.
 */
export function createTracestreamTriageSourceFromReaders({
  readers,
  notifier,
}: {
  readers: TracestreamTriageReaders;
  notifier?: TriageChangeNotifier;
}): TriageIssueSource {
  return createLinkedStreamTriageSource({
    sourceId: TRACESTREAM_TRIAGE_SOURCE_ID,
    title: "Trace streams",
    kind: TRACE_TRIAGE_KIND,
    accessRule: tracestreamAccess.read,
    resourceType: tracestreamResourceTypes.stream,
    listLinkedSystemIds: readers.listLinkedSystemIds,
    listLinkedStreamStatuses: readers.listLinkedStreamStatuses,
    events: TRACESTREAM_TRIAGE_EVENTS,
    href: ({ streamId }) =>
      resolveRoute(tracestreamRoutes.routes.detail, { streamId }),
    notifier,
  });
}

/**
 * The tracestream triage source: one issue per linked system of a stream whose
 * newest recent important event is signal-worthy. Reads every linked system
 * from the durable link table, then the existing set-based status query.
 */
export function createTracestreamTriageSource({
  db,
  notifier,
  now = () => new Date(),
}: {
  db: SafeDatabase<typeof schema>;
  notifier?: TriageChangeNotifier;
  now?: () => Date;
}): TriageIssueSource {
  const links = createSystemLinkStore({ db });
  return createTracestreamTriageSourceFromReaders({
    readers: {
      listLinkedSystemIds: async () => {
        const rows = await db
          .selectDistinct({ systemId: traceStreamSystemLinks.systemId })
          .from(traceStreamSystemLinks);
        return rows.map((r) => r.systemId);
      },
      listLinkedStreamStatuses: ({ systemIds }) =>
        links.listLinkedStreamStatuses({
          systemIds,
          since: new Date(now().getTime() - LINKED_STATUS_WINDOW_MS),
        }),
    },
    notifier,
  });
}
