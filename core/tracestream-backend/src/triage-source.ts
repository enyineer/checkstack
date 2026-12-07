import type { SafeDatabase } from "@checkstack/backend-api";
import { resolveRoute } from "@checkstack/common";
import {
  tracestreamAccess,
  tracestreamResourceTypes,
  tracestreamRoutes,
  type TracestreamSignalEventType,
} from "@checkstack/tracestream-common";
import {
  createLinkedStreamTriageSource,
  type LinkedStreamEventMapping,
  type TriageChangeNotifier,
  type TriageIssueSource,
} from "@checkstack/triage-backend";
import * as schema from "./schema";
import { traceStreamSystemLinks } from "./schema";
import { createSystemLinkStore } from "./storage/postgres/system-links";

/** Stable triage source id (same as the dashboard signal source). */
export const TRACESTREAM_TRIAGE_SOURCE_ID = "tracestream";

/** Look-back window for a stream's newest important event (as the dashboard). */
const LINKED_STATUS_WINDOW_MS = 24 * 3_600_000;

/**
 * Signal-worthy event types, mirroring the dashboard filler: an error spike is
 * degraded (warn). The key set is the shared `TRACESTREAM_SIGNAL_EVENT_TYPES`.
 */
export const TRACESTREAM_TRIAGE_EVENTS = {
  error_spike: { severity: "warn", title: "Trace error spike" },
} satisfies Record<TracestreamSignalEventType, LinkedStreamEventMapping>;

/**
 * The tracestream triage source: one issue per linked system of a stream
 * whose newest recent important event is an error spike. Triage gates it on
 * `tracestream.stream.read` per STREAM id.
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
  return createLinkedStreamTriageSource({
    sourceId: TRACESTREAM_TRIAGE_SOURCE_ID,
    kind: "trace",
    accessRule: tracestreamAccess.read,
    resourceType: tracestreamResourceTypes.stream,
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
    events: TRACESTREAM_TRIAGE_EVENTS,
    href: ({ streamId }) =>
      resolveRoute(tracestreamRoutes.routes.detail, { streamId }),
    notifier,
  });
}
