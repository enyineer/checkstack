import { STATUS_WORD, type StatusKind } from "@checkstack/common";
import {
  healthStatusToKind,
  type SystemHealthStatus,
} from "@checkstack/healthcheck-common";
import { resolveSystemStatus } from "@checkstack/triage-common";

/** The glyph and its accessible name for a starred / recent system. */
export interface NavDecoratorModel {
  kind: StatusKind;
  label: string;
}

/**
 * The status glyph for one system: the ONE system status model (the worst of
 * the triage issue verdict and the measured health), so the sidebar never
 * shows a green square for a system Home reports as Down. `undefined` while
 * the health read has not returned or when the system is missing from it (no
 * read access), so nothing is drawn. A system with no measured health and no
 * verdict reads "No data", never "Up". Pure.
 */
export function navDecoratorModel({
  statuses,
  verdicts,
  systemId,
}: {
  statuses: Readonly<Record<string, { status: SystemHealthStatus }>> | undefined;
  /** Triage issue verdicts per system; `undefined` while unanswered/denied. */
  verdicts?: ReadonlyMap<string, StatusKind | null> | undefined;
  systemId: string;
}): NavDecoratorModel | undefined {
  const entry = statuses?.[systemId];
  if (!entry) return undefined;
  const kind = resolveSystemStatus({
    issueStatus: verdicts?.get(systemId) ?? null,
    healthStatus: healthStatusToKind({ status: entry.status }),
  });
  return { kind, label: STATUS_WORD[kind] };
}
