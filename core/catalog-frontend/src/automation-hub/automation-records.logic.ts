import { resolveRoute } from "@checkstack/common";
import {
  automationRoutes,
  type ListArtifactsResult,
  type ListedArtifact,
} from "@checkstack/automation-common";
import type { SystemTabStateReport } from "@checkstack/catalog-common";

/** Most open records the section loads for one system. */
export const SYSTEM_RECORDS_LIMIT = 200;

/**
 * The ONE query input the "Automation records" section body and its state
 * probe share (same TanStack key, so the probe costs no extra request): the
 * OPEN artifacts whose key is this system, across every automation the caller
 * can read.
 */
export function systemRecordsQueryInput({ systemId }: { systemId: string }) {
  return { key: systemId, state: "open", limit: SYSTEM_RECORDS_LIMIT } as const;
}

/**
 * Section state: shown only when an automation keeps an open record about the
 * system. No count, so the Automations tab badge keeps counting automations.
 */
export function automationRecordsSectionState({
  data,
}: {
  data: Pick<ListArtifactsResult, "items"> | undefined;
}): SystemTabStateReport {
  return { visible: (data?.items.length ?? 0) > 0 };
}

/** One record of the section. */
export interface SystemRecord {
  id: string;
  typeLabel: string;
  createdAt: Date;
  runHref: string;
  data: Record<string, unknown>;
  artifactType: string;
}

/** The open records one automation keeps about the system. */
export interface SystemRecordGroup {
  automationId: string;
  automationName: string;
  editHref: string;
  /** Newest first. */
  records: SystemRecord[];
}

/**
 * Group the system's open records by automation: the automation with the
 * newest record first (ties by name), records newest first. Pure.
 */
export function groupRecordsByAutomation({
  items,
  typeLabel,
}: {
  items: readonly ListedArtifact[];
  typeLabel: (type: string) => string;
}): SystemRecordGroup[] {
  const groups = new Map<string, SystemRecordGroup>();
  for (const item of items) {
    let group = groups.get(item.automationId);
    if (!group) {
      group = {
        automationId: item.automationId,
        automationName: item.automationName,
        editHref: resolveRoute(automationRoutes.routes.edit, {
          automationId: item.automationId,
        }),
        records: [],
      };
      groups.set(item.automationId, group);
    }
    group.records.push({
      id: item.id,
      typeLabel: typeLabel(item.artifactType),
      createdAt: new Date(item.createdAt),
      runHref: resolveRoute(automationRoutes.routes.runDetail, {
        automationId: item.automationId,
        runId: item.runId,
      }),
      data: item.data,
      artifactType: item.artifactType,
    });
  }
  const newest = (group: SystemRecordGroup) =>
    Math.max(...group.records.map((record) => record.createdAt.getTime()));
  return [...groups.values()]
    .map((group) => ({
      ...group,
      records: group.records.toSorted(
        (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
      ),
    }))
    .toSorted(
      (a, b) =>
        newest(b) - newest(a) || a.automationName.localeCompare(b.automationName),
    );
}
