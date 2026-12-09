import {
  qualifyAccessRuleId,
  type AccessRule,
  type StatusKind,
} from "@checkstack/common";
import {
  toneToSeverity,
  type TriageIssueDraft,
  type TriageIssueKind,
  type TriageSeverity,
} from "@checkstack/triage-common";

/**
 * The legacy dashboard signal shape (`SystemSignal` from `catalog-common`),
 * spelled structurally so triage, a platform plugin, does not import the
 * catalog. Any `SystemSignal` is assignable to it.
 */
export interface LegacySystemSignal {
  source: string;
  tone: "error" | "warn" | "info";
  status?: StatusKind;
  label: string;
  detail?: string;
  href?: string;
  accessRule?: AccessRule;
  since?: string;
}

/**
 * Convert one legacy signal into a triage draft. Domain plugins use it to
 * migrate a signal deriver they already share with the frontend: they pass the
 * stable `dedupeKey` (and, where they know better than the tone, the severity
 * and kind).
 */
export function signalToDraft({
  systemId,
  signal,
  dedupeKey,
  kind,
  severity,
  extra,
}: {
  systemId: string;
  signal: LegacySystemSignal;
  dedupeKey: string;
  kind?: TriageIssueKind;
  severity?: TriageSeverity;
  extra?: Partial<TriageIssueDraft>;
}): TriageIssueDraft {
  const draft: TriageIssueDraft = {
    systemId,
    dedupeKey,
    severity: severity ?? toneToSeverity({ tone: signal.tone }),
    title: signal.label,
  };
  if (kind) draft.kind = kind;
  if (signal.status) draft.status = signal.status;
  if (signal.detail !== undefined) draft.detail = signal.detail;
  if (signal.href !== undefined) draft.href = signal.href;
  if (signal.since !== undefined) draft.since = signal.since;
  if (signal.accessRule) {
    draft.accessRule = qualifyAccessRuleId(
      { pluginId: signal.accessRule.pluginId },
      signal.accessRule,
    );
  }
  return { ...draft, ...extra };
}
