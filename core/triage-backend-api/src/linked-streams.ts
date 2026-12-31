import { type AccessRule, type Text } from "@checkstack/common";
import type {
  TriageIssueDraft,
  TriageIssueKind,
  TriageIssueKindDefinition,
  TriageSeverity,
} from "@checkstack/triage-common";
import type {
  TriageChangeNotifier,
  TriageIssueSource,
} from "./extension-points";

/**
 * The linked-stream status shape the telemetry stream plugins (logs, metrics,
 * traces) already compute for the dashboard (`listLinkedStreamStatuses`),
 * spelled structurally so triage imports no telemetry package.
 */
export interface LinkedStreamStatusLike {
  id: string;
  name: string;
  systemIds: readonly string[];
  lastImportantEvent: { type: string; ts: Date | string } | null;
}

/** How one important-event type of a stream becomes a triage issue. */
export interface LinkedStreamEventMapping {
  severity: TriageSeverity;
  title: string;
}

/**
 * Pure deriver: one triage issue per (stream with a signal-worthy recent
 * event, linked system). Keyed by the stream id and GATED on the stream id:
 * stream team grants are keyed on streams, not systems.
 */
export function deriveLinkedStreamDrafts({
  statuses,
  kind,
  events,
  href,
  linkAccessRule,
}: {
  statuses: readonly LinkedStreamStatusLike[];
  kind: TriageIssueKind;
  /** Signal-worthy event types; every other type is ignored. */
  events: Readonly<Record<string, LinkedStreamEventMapping>>;
  /** Resolved route to a stream. */
  href: (args: { streamId: string }) => string;
  /** Rule the link target needs (the stream read rule). */
  linkAccessRule: AccessRule;
}): TriageIssueDraft[] {
  const accessRule = linkAccessRule.qualifiedId;
  const drafts: TriageIssueDraft[] = [];
  for (const status of statuses) {
    const event = status.lastImportantEvent;
    if (!event) continue;
    const mapping = events[event.type];
    if (!mapping) continue;
    for (const systemId of status.systemIds) {
      drafts.push({
        systemId,
        dedupeKey: status.id,
        kind,
        severity: mapping.severity,
        title: mapping.title,
        detail: status.name,
        since: new Date(event.ts).toISOString(),
        href: href({ streamId: status.id }),
        accessRule,
        gateResourceId: status.id,
      });
    }
  }
  return drafts;
}

/**
 * Build a triage source for a telemetry stream plugin from its existing
 * linked-stream status query. `listLinkedSystemIds` returns every system that
 * has at least one linked stream (one indexed DISTINCT over the link table),
 * so the source covers ALL systems from durable storage.
 */
export function createLinkedStreamTriageSource({
  sourceId,
  title,
  kind,
  accessRule,
  resourceType,
  listLinkedSystemIds,
  listLinkedStreamStatuses,
  events,
  href,
  notifier,
}: {
  sourceId: string;
  /** Human title of the source, shown when the caller cannot read it. */
  title: Text;
  kind: TriageIssueKindDefinition;
  /** The stream read rule; also the link rule. */
  accessRule: AccessRule;
  /** The stream resource type team grants are keyed on. */
  resourceType: string;
  listLinkedSystemIds: () => Promise<string[]>;
  listLinkedStreamStatuses: (args: {
    systemIds: string[];
  }) => Promise<readonly LinkedStreamStatusLike[]>;
  events: Readonly<Record<string, LinkedStreamEventMapping>>;
  href: (args: { streamId: string }) => string;
  notifier?: TriageChangeNotifier;
}): TriageIssueSource {
  return {
    id: sourceId,
    label: title,
    kinds: [kind],
    accessRule,
    resourceType,
    readForSystems: async ({ systemIds }) => {
      if (systemIds.length === 0) return [];
      return deriveLinkedStreamDrafts({
        statuses: await listLinkedStreamStatuses({ systemIds: [...systemIds] }),
        kind: kind.id,
        events,
        href,
        linkAccessRule: accessRule,
      });
    },
    readAll: async () => {
      const systemIds = await listLinkedSystemIds();
      if (systemIds.length === 0) return [];
      return deriveLinkedStreamDrafts({
        statuses: await listLinkedStreamStatuses({ systemIds }),
        kind: kind.id,
        events,
        href,
        linkAccessRule: accessRule,
      });
    },
    subscribe: notifier
      ? (listener) => notifier.subscribe(listener)
      : undefined,
  };
}
