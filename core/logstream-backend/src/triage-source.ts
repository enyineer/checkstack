import { defineTriageIssueKind } from "@checkstack/triage-common";
import type { SafeDatabase } from "@checkstack/backend-api";
import { resolveRoute } from "@checkstack/common";
import {
  logstreamAccess,
  logstreamResourceTypes,
  logstreamRoutes,
  type LogstreamSignalEventType,
  pluginMetadata,
} from "@checkstack/logstream-common";
import {
  createLinkedStreamTriageSource,
  type LinkedStreamEventMapping,
  type LinkedStreamStatusLike,
  type TriageChangeNotifier,
  type TriageIssueSource,
} from "@checkstack/triage-backend-api";
import * as schema from "./schema";
import { logStreamSystemLinks } from "./schema";
import { createSystemLinkOperations } from "./api/system-links";

/**
 * The triage issue kind this plugin reports.
 */
export const LOG_PATTERN_TRIAGE_KIND = defineTriageIssueKind({
  plugin: pluginMetadata,
  id: "log_pattern",
  label: "Log pattern",
  reason: "Log alert",
});

/** Stable triage source id (same as the dashboard signal source). */
export const LOGSTREAM_TRIAGE_SOURCE_ID = "logstream.issues";

/**
 * Signal-worthy event types, mirroring the dashboard filler: a log `spike` is
 * degraded (warn). The key set is the shared `LOGSTREAM_SIGNAL_EVENT_TYPES`
 * the status query filters on, so a non-signal event never masks a spike.
 */
export const LOGSTREAM_TRIAGE_EVENTS = {
  spike: { severity: "warn", title: "Log error spike" },
} satisfies Record<LogstreamSignalEventType, LinkedStreamEventMapping>;

/** The reads a linked-stream triage source needs (the DB wiring supplies them). */
export interface LogstreamTriageReaders {
  listLinkedSystemIds: () => Promise<string[]>;
  listLinkedStreamStatuses: (args: {
    systemIds: string[];
  }) => Promise<readonly LinkedStreamStatusLike[]>;
}

/**
 * The logstream triage source over explicit readers (what the tests drive).
 * Triage gates it on `logstream.stream.read` per STREAM id.
 */
export function createLogstreamTriageSourceFromReaders({
  readers,
  notifier,
}: {
  readers: LogstreamTriageReaders;
  notifier?: TriageChangeNotifier;
}): TriageIssueSource {
  return createLinkedStreamTriageSource({
    sourceId: LOGSTREAM_TRIAGE_SOURCE_ID,
    title: "Log streams",
    kind: LOG_PATTERN_TRIAGE_KIND,
    accessRule: logstreamAccess.read,
    resourceType: logstreamResourceTypes.stream,
    listLinkedSystemIds: readers.listLinkedSystemIds,
    listLinkedStreamStatuses: readers.listLinkedStreamStatuses,
    events: LOGSTREAM_TRIAGE_EVENTS,
    href: ({ streamId }) =>
      resolveRoute(logstreamRoutes.routes.detail, { streamId }),
    notifier,
  });
}

/**
 * The logstream triage source: one issue per linked system of a stream whose
 * newest recent important event is signal-worthy. Reads every linked system
 * from the durable link table, then the existing set-based status query.
 */
export function createLogstreamTriageSource({
  db,
  notifier,
}: {
  db: SafeDatabase<typeof schema>;
  notifier?: TriageChangeNotifier;
}): TriageIssueSource {
  const links = createSystemLinkOperations({ db });
  return createLogstreamTriageSourceFromReaders({
    readers: {
      listLinkedSystemIds: async () => {
        const rows = await db
          .selectDistinct({ systemId: logStreamSystemLinks.systemId })
          .from(logStreamSystemLinks);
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
