import type { SafeDatabase } from "@checkstack/backend-api";
import { resolveRoute } from "@checkstack/common";
import {
  logstreamAccess,
  logstreamResourceTypes,
  logstreamRoutes,
  type LogstreamSignalEventType,
} from "@checkstack/logstream-common";
import {
  createLinkedStreamTriageSource,
  type LinkedStreamEventMapping,
  type TriageChangeNotifier,
  type TriageIssueSource,
} from "@checkstack/triage-backend";
import * as schema from "./schema";
import { logStreamSystemLinks } from "./schema";
import { createSystemLinkOperations } from "./api/system-links";

/** Stable triage source id (same as the dashboard signal source). */
export const LOGSTREAM_TRIAGE_SOURCE_ID = "logstream";

/**
 * Signal-worthy event types, mirroring the dashboard filler: a log `spike` is
 * degraded (warn). The key set is the shared `LOGSTREAM_SIGNAL_EVENT_TYPES`
 * the status query filters on, so a non-signal event never masks a spike.
 */
export const LOGSTREAM_TRIAGE_EVENTS = {
  spike: { severity: "warn", title: "Log error spike" },
} satisfies Record<LogstreamSignalEventType, LinkedStreamEventMapping>;

/**
 * The logstream triage source: one issue per linked system of a stream whose
 * newest recent important event is a spike. Reads every linked system from
 * the durable link table, then the existing set-based status query. Triage
 * gates it on `logstream.stream.read` per STREAM id.
 */
export function createLogstreamTriageSource({
  db,
  notifier,
}: {
  db: SafeDatabase<typeof schema>;
  notifier?: TriageChangeNotifier;
}): TriageIssueSource {
  const links = createSystemLinkOperations({ db });
  return createLinkedStreamTriageSource({
    sourceId: LOGSTREAM_TRIAGE_SOURCE_ID,
    kind: "log_pattern",
    accessRule: logstreamAccess.read,
    resourceType: logstreamResourceTypes.stream,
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
    events: LOGSTREAM_TRIAGE_EVENTS,
    href: ({ streamId }) =>
      resolveRoute(logstreamRoutes.routes.detail, { streamId }),
    notifier,
  });
}
