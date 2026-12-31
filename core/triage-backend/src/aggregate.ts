import {
  resolveText,
  STATUS_RANK,
  worstStatus,
  type StatusKind,
  unknownName,
} from "@checkstack/common";
import {
  SEVERITY_RANK,
  severityToTone,
  worseSeverity,
  type TriageAcknowledgement,
  type TriageDownstreamSystem,
  type TriageGroup,
  type TriageIssue,
  type TriageIssueDraft,
  OTHER_TRIAGE_ISSUE_KIND,
  type TriageIssueKind,
  type TriageIssueKindDefinition,
  type TriageOwnerSource,
  type TriageSeverity,
} from "@checkstack/triage-common";

/**
 * Pure triage aggregation: merge, dedupe, fold, fingerprint, acknowledge,
 * snooze and sort. No I/O, so every rule is unit-tested in `aggregate.test.ts`.
 */

/** Sorts unknown `since` values after every real timestamp. */
const NO_SINCE = "\uFFFF";

/** One source's drafts (already gated, or the global set). */
export interface SourceDrafts {
  sourceId: string;
  /** The source's declared kinds; a draft without its own kind gets the first. */
  kinds: readonly [TriageIssueKindDefinition, ...TriageIssueKindDefinition[]];
  drafts: readonly TriageIssueDraft[];
}

/** The kinds the given sources declare, by id. */
export function kindsOf({
  sources,
}: {
  sources: readonly Pick<SourceDrafts, "kinds">[];
}): Map<TriageIssueKind, TriageIssueKindDefinition> {
  return new Map(
    sources.flatMap((source) => source.kinds.map((kind) => [kind.id, kind] as const)),
  );
}

/** The status a draft without an explicit one stands for. */
export function defaultStatusFor({
  severity,
}: {
  severity: TriageSeverity;
}): StatusKind | null {
  if (severity === "critical" || severity === "error") return "down";
  if (severity === "warn") return "degraded";
  return null;
}

/** `${source}:${systemId}:${dedupeKey}` */
export function issueIdOf({
  sourceId,
  systemId,
  dedupeKey,
}: {
  sourceId: string;
  systemId: string;
  dedupeKey: string;
}): string {
  return `${sourceId}:${systemId}:${dedupeKey}`;
}

function earliest(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a <= b ? a : b;
}

/**
 * What a kind may claim about a system. Only a kind with `canReportDown` can
 * say Down; every other kind reads as Degraded at worst, in status and in
 * severity, so a missed SLO never looks like an outage. Pure.
 */
export function capForKind({
  kind,
  severity,
  status,
}: {
  kind: Pick<TriageIssueKindDefinition, "canReportDown">;
  severity: TriageSeverity;
  status: StatusKind | null;
}): { severity: TriageSeverity; status: StatusKind | null } {
  if (kind.canReportDown) return { severity, status };
  return {
    severity: severity === "critical" || severity === "error" ? "warn" : severity,
    status: status === "down" ? "degraded" : status,
  };
}

/** `${source}:${dedupeKey}`: the same underlying object on every system. */
export function spanningIdOf({
  sourceId,
  dedupeKey,
}: {
  sourceId: string;
  dedupeKey: string;
}): string {
  return `${sourceId}:${dedupeKey}`;
}

function toIssue({
  sourceId,
  defaultKind: sourceKind,
  kinds,
  draft,
}: {
  sourceId: string;
  /** The source's first declared kind. */
  defaultKind: TriageIssueKindDefinition;
  kinds: ReadonlyMap<TriageIssueKind, TriageIssueKindDefinition>;
  draft: TriageIssueDraft;
}): TriageIssue {
  const kind =
    draft.kind === undefined
      ? sourceKind
      : (kinds.get(draft.kind) ?? { ...OTHER_TRIAGE_ISSUE_KIND, id: draft.kind });
  const { severity, status } = capForKind({
    kind,
    severity: draft.severity,
    status: draft.status ?? defaultStatusFor({ severity: draft.severity }),
  });
  const issue: TriageIssue = {
    id: issueIdOf({ sourceId, systemId: draft.systemId, dedupeKey: draft.dedupeKey }),
    systemId: draft.systemId,
    environmentId: draft.environmentId ?? null,
    problemHref: draft.problemHref ?? null,
    source: sourceId,
    kind: kind.id,
    kindLabel: resolveText(kind.label),
    kindReason: resolveText(kind.reason),
    severity,
    tone: severityToTone({ severity }),
    status,
    title: draft.title,
    since: draft.since ?? null,
    foldedCount: draft.foldedCount ?? 1,
    foldedUnit: draft.foldedUnit ?? "alerts",
    foldedIssueIds: [],
    expectedDuringMaintenance: false,
  };
  if (kind.primaryActionLabel !== undefined) {
    issue.primaryActionLabel = resolveText(kind.primaryActionLabel);
  }
  if (draft.detail !== undefined) issue.detail = draft.detail;
  if (draft.href !== undefined) issue.href = draft.href;
  if (draft.reference !== undefined) issue.reference = draft.reference;
  if (draft.accessRule !== undefined) issue.accessRule = draft.accessRule;
  if (draft.relatedIncidentId !== undefined) {
    issue.relatedIncidentId = draft.relatedIncidentId;
  }
  if (draft.causedBySystemId !== undefined) {
    issue.causedBySystemId = draft.causedBySystemId;
  }
  if (kind.countsForVisitors) issue.countsForVisitors = true;
  if (kind.spansSystems) {
    issue.spanningId = spanningIdOf({ sourceId, dedupeKey: draft.dedupeKey });
  }
  return issue;
}

/**
 * Rule 1 (dedupe): drafts with the same `(source, systemId, dedupeKey)`
 * collapse into one issue. `foldedCount` sums, the worst severity wins (and
 * brings its title/status), and `since` is the earliest.
 */
export function mergeDrafts({
  sources,
}: {
  sources: readonly SourceDrafts[];
}): TriageIssue[] {
  const byId = new Map<string, TriageIssue>();
  const kinds = kindsOf({ sources });
  for (const { sourceId, kinds: sourceKinds, drafts } of sources) {
    for (const draft of drafts) {
      const next = toIssue({
        sourceId,
        defaultKind: sourceKinds[0],
        kinds,
        draft,
      });
      const existing = byId.get(next.id);
      if (!existing) {
        byId.set(next.id, next);
        continue;
      }
      const worse =
        SEVERITY_RANK[next.severity] > SEVERITY_RANK[existing.severity]
          ? next
          : existing;
      byId.set(next.id, {
        ...worse,
        foldedCount: existing.foldedCount + next.foldedCount,
        since: earliest(existing.since, next.since),
      });
    }
  }
  return [...byId.values()];
}

/**
 * Rule 4 (expected issues): while an issue of a kind that `demotes` others is
 * on a system (an in-progress maintenance), issues of the demoted kinds are
 * EXPECTED - demoted to `info` / `maintenance`, flagged, and still shown
 * (never hidden). The kinds come from the contributing plugins.
 */
export function applyDemotions({
  issues,
  kinds,
}: {
  issues: readonly TriageIssue[];
  kinds: ReadonlyMap<TriageIssueKind, TriageIssueKindDefinition>;
}): TriageIssue[] {
  // Demoted kind -> the status the demoting kind says they stand for. When two
  // present kinds demote the same kind, the first by id wins (stable).
  const demoted = new Map<TriageIssueKind, StatusKind | null>();
  for (const kindId of [...new Set(issues.map((issue) => issue.kind))].toSorted()) {
    const definition = kinds.get(kindId);
    for (const target of definition?.demotes ?? []) {
      if (!demoted.has(target)) demoted.set(target, definition?.demotedStatus ?? null);
    }
  }
  if (demoted.size === 0) return [...issues];
  return issues.map((issue) =>
    demoted.has(issue.kind)
      ? {
          ...issue,
          severity: "info",
          tone: "info",
          status: demoted.get(issue.kind) ?? null,
          expectedDuringMaintenance: true,
        }
      : issue,
  );
}

/**
 * Rule 2 (folding): for each kind that `absorbs` others (an open incident
 * absorbs check failures), issues of the absorbed kinds fold INTO the worst
 * issue of the absorbing kind (`foldedCount` adds up, unit "alerts"). An issue
 * folds only when the target is at least as bad by BOTH measures: severity
 * (urgency) and status (what the system reads as). So absorbing never makes a
 * system look better: a minor (neutral) incident never hides a down check, and
 * a major (degraded) incident never turns a down system degraded. Kinds apply
 * in id order, so the result is stable.
 */
export function applyFolding({
  issues,
  kinds,
}: {
  issues: readonly TriageIssue[];
  kinds: ReadonlyMap<TriageIssueKind, TriageIssueKindDefinition>;
}): TriageIssue[] {
  let current = [...issues];
  const absorbing = [...kinds.values()]
    .filter((kind) => (kind.absorbs ?? []).length > 0)
    .toSorted((a, b) => a.id.localeCompare(b.id));
  for (const kind of absorbing) {
    const absorbed = new Set(kind.absorbs);
    const targets = current.filter((i) => i.kind === kind.id);
    if (targets.length === 0) continue;
    const target = targets.toSorted(
      (a, b) =>
        SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
        (a.since ?? NO_SINCE).localeCompare(b.since ?? NO_SINCE) ||
        a.id.localeCompare(b.id),
    )[0];
    // Folding hides the absorbed issue's own row, so it must never improve
    // what the system reads as: a down check stays its own row next to an
    // incident that only reads `degraded` (the one-system-three-statuses bug).
    const targetRank = statusRankOf({ status: target.status });
    const folded = current.filter(
      (i) =>
        absorbed.has(i.kind) &&
        SEVERITY_RANK[i.severity] <= SEVERITY_RANK[target.severity] &&
        statusRankOf({ status: i.status }) <= targetRank,
    );
    if (folded.length === 0) continue;
    const foldedIds = new Set(folded.map((i) => i.id));
    const merged: TriageIssue = {
      ...target,
      foldedCount:
        target.foldedCount + folded.reduce((sum, i) => sum + i.foldedCount, 0),
      foldedUnit: "alerts",
      foldedIssueIds: [...target.foldedIssueIds, ...folded.map((i) => i.id)],
    };
    current = current
      .filter((i) => !foldedIds.has(i.id))
      .map((i) => (i.id === target.id ? merged : i));
  }
  return current;
}

/** Rank of an issue status; a neutral (null) status ranks below every kind. */
function statusRankOf({ status }: { status: StatusKind | null }): number {
  return status ? STATUS_RANK[status] : -1;
}

/** Group issues per system, then apply the per-system rules (4, then 2), driven by the declared kinds. */
export function computeSystemIssues({
  sources,
}: {
  sources: readonly SourceDrafts[];
}): Map<string, TriageIssue[]> {
  const bySystem = new Map<string, TriageIssue[]>();
  const kinds = kindsOf({ sources });
  for (const issue of mergeDrafts({ sources })) {
    const list = bySystem.get(issue.systemId) ?? [];
    list.push(issue);
    bySystem.set(issue.systemId, list);
  }
  for (const [systemId, issues] of bySystem) {
    bySystem.set(
      systemId,
      applyFolding({ issues: applyDemotions({ issues, kinds }), kinds }),
    );
  }
  return bySystem;
}

/** Keep issues of `environmentId` and environment-less ones. `undefined`/`null` keeps all. */
export function filterByEnvironment({
  issues,
  environmentId,
}: {
  issues: readonly TriageIssue[];
  environmentId: string | null | undefined;
}): TriageIssue[] {
  if (!environmentId) return [...issues];
  return issues.filter(
    (i) => i.environmentId === null || i.environmentId === environmentId,
  );
}

// ─── Fingerprints ────────────────────────────────────────────────────────────

/**
 * The escalation descriptor of a system: its sources with each source's worst
 * severity, sorted (`healthcheck:error|slo:warn`). Stored with an ack/snooze.
 */
export function fingerprintOf({
  issues,
}: {
  issues: readonly TriageIssue[];
}): string {
  const worst = new Map<string, TriageSeverity>();
  for (const issue of issues) {
    const prev = worst.get(issue.source);
    worst.set(
      issue.source,
      prev ? worseSeverity({ a: prev, b: issue.severity }) : issue.severity,
    );
  }
  return [...worst.entries()]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([source, severity]) => `${source}:${severity}`)
    .join("|");
}

function parseFingerprint(fingerprint: string): Map<string, number> {
  const parsed = new Map<string, number>();
  if (!fingerprint) return parsed;
  for (const part of fingerprint.split("|")) {
    const at = part.lastIndexOf(":");
    if (at <= 0) continue;
    const severity = part.slice(at + 1) as TriageSeverity;
    const rank = SEVERITY_RANK[severity];
    if (rank !== undefined) parsed.set(part.slice(0, at), rank);
  }
  return parsed;
}

/**
 * Did the system get WORSE since `previous`? A new source, or a source whose
 * worst severity went up. De-escalation and the same problems recurring are
 * not escalation (so a flapping check does not keep clearing acks).
 */
export function isEscalation({
  previous,
  current,
}: {
  previous: string;
  current: string;
}): boolean {
  const before = parseFingerprint(previous);
  for (const [source, rank] of parseFingerprint(current)) {
    const was = before.get(source);
    if (was === undefined || rank > was) return true;
  }
  return false;
}

/**
 * Opaque public form of a descriptor (FNV-1a, hex), so the API does not reveal
 * which sources a system has to a viewer who cannot read all of them.
 */
export function hashFingerprint({ fingerprint }: { fingerprint: string }): string {
  let hash = 0x81_1C_9D_C5;
  for (let i = 0; i < fingerprint.length; i++) {
    hash ^= fingerprint.codePointAt(i) ?? 0;
    hash = Math.imul(hash, 0x01_00_01_93) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

// ─── Downstream folding ──────────────────────────────────────────────────────

export interface SystemIssueSet {
  systemId: string;
  issues: TriageIssue[];
  downstream: TriageDownstreamSystem[];
}

/**
 * Rule 3 (downstream): a system whose ONLY issues name an upstream cause
 * (`causedBySystemId`, set by the dependency source) caused by upstream systems that are themselves in the list WITH a problem of their
 * own folds under the first such upstream ("Affected downstream: N"). It keeps
 * its own status there, so a surface that shows it on its own row still knows it. In a
 * dependency cycle where both sides only have dependency issues, neither is a
 * root, so nothing is hidden.
 */
export function foldDownstream({
  sets,
}: {
  sets: readonly SystemIssueSet[];
}): SystemIssueSet[] {
  const isOnlyDependency = (set: SystemIssueSet): boolean =>
    set.issues.length > 0 &&
    set.issues.every((i) => i.causedBySystemId);
  const roots = new Set(
    sets.filter((s) => !isOnlyDependency(s)).map((s) => s.systemId),
  );
  const out = new Map(
    sets.map((s) => [
      s.systemId,
      { ...s, downstream: [...s.downstream] },
    ]),
  );
  for (const set of sets) {
    if (!isOnlyDependency(set)) continue;
    const causes = [
      ...new Set(set.issues.map((i) => i.causedBySystemId ?? "")),
    ].toSorted();
    if (!causes.every((c) => roots.has(c))) continue;
    const root = out.get(causes[0]);
    if (!root) continue;
    const { status, since } = summarize({ issues: set.issues });
    const visitorStatus = worstStatus({
      statuses: set.issues.map((i) => (i.countsForVisitors ? i.status : null)),
    });
    root.downstream.push({
      systemId: set.systemId,
      status,
      since,
      ...(visitorStatus ? { visitorStatus } : {}),
    });
    out.delete(set.systemId);
  }
  return [...out.values()];
}

// ─── Groups ──────────────────────────────────────────────────────────────────

export interface SystemDescription {
  name: string;
  href: string | null;
  ownerTeam: { id: string; name: string } | null;
  /** Where `ownerTeam` came from; `null`/absent when there is no team. */
  ownerSource?: TriageOwnerSource | null;
  /** The person handling the system's open problems, when a provider names one. */
  responder?: { userId: string; name: string } | null;
}

export interface StoredAck {
  byUserId: string;
  byName: string;
  at: string;
  note: string | null;
  fingerprint: string;
}

export interface StoredSnooze {
  until: string;
  fingerprint: string;
}

/** Group fields derived from its issues (status, worst severity, since, folded). */
export function summarize({ issues }: { issues: readonly TriageIssue[] }): {
  status: StatusKind | null;
  worstSeverity: TriageSeverity;
  since: string | null;
  foldedTotal: number;
} {
  let worst: TriageSeverity = "info";
  let since: string | null = null;
  let foldedTotal = 0;
  for (const issue of issues) {
    worst = worseSeverity({ a: worst, b: issue.severity });
    since = earliest(since, issue.since);
    foldedTotal += issue.foldedCount;
  }
  return {
    status: worstStatus({ statuses: issues.map((i) => i.status) }) ?? null,
    worstSeverity: worst,
    since,
    foldedTotal,
  };
}

/** Sort issues inside a group: worst severity, then oldest, then id. */
export function sortIssues({
  issues,
}: {
  issues: readonly TriageIssue[];
}): TriageIssue[] {
  return issues.toSorted(
    (a, b) =>
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
      (a.since ?? NO_SINCE).localeCompare(b.since ?? NO_SINCE) ||
      a.id.localeCompare(b.id),
  );
}

/**
 * Group order: unacknowledged first; then worst severity; then more issues;
 * then oldest `since` (unknown last); then name.
 */
export function compareGroups(a: TriageGroup, b: TriageGroup): number {
  const ackA = a.acknowledgement ? 1 : 0;
  const ackB = b.acknowledgement ? 1 : 0;
  return (
    ackA - ackB ||
    SEVERITY_RANK[b.worstSeverity] - SEVERITY_RANK[a.worstSeverity] ||
    b.issues.length - a.issues.length ||
    (a.since ?? NO_SINCE).localeCompare(b.since ?? NO_SINCE) ||
    a.systemName.localeCompare(b.systemName) ||
    a.systemId.localeCompare(b.systemId)
  );
}

/** The acknowledgement that still applies: none once the system got worse. */
export function activeAcknowledgement({
  ack,
  descriptor,
}: {
  ack: StoredAck | undefined;
  descriptor: string;
}): TriageAcknowledgement | null {
  if (!ack || isEscalation({ previous: ack.fingerprint, current: descriptor })) {
    return null;
  }
  return { byUserId: ack.byUserId, byName: ack.byName, at: ack.at, note: ack.note };
}

/** The end of the caller's snooze that still applies, else `null`. */
export function activeSnooze({
  snooze,
  descriptor,
  now,
}: {
  snooze: StoredSnooze | undefined;
  descriptor: string;
  now: Date;
}): string | null {
  if (!snooze || new Date(snooze.until).getTime() <= now.getTime()) return null;
  return isEscalation({ previous: snooze.fingerprint, current: descriptor })
    ? null
    : snooze.until;
}

export interface BuildGroupsResult {
  /** Visible groups, sorted. */
  groups: TriageGroup[];
  /** Groups hidden by the caller's snooze. */
  snoozedCount: number;
  /** Acks whose system escalated: delete them (the descriptor is global). */
  escalatedAckSystemIds: string[];
}

/**
 * Build the caller's groups from their gated per-system issues.
 *
 * `globalFingerprints` are computed from the UNGATED issues, so an ack (shared)
 * clears the same way for every viewer, whatever sources they can read.
 */
export function buildGroups({
  issuesBySystem,
  globalFingerprints,
  describe,
  acks,
  snoozes,
  now,
  environmentId,
  includeSnoozed,
  includeAcknowledged,
}: {
  issuesBySystem: ReadonlyMap<string, readonly TriageIssue[]>;
  globalFingerprints: ReadonlyMap<string, string>;
  describe: ReadonlyMap<string, SystemDescription>;
  acks: ReadonlyMap<string, StoredAck>;
  snoozes: ReadonlyMap<string, StoredSnooze>;
  now: Date;
  environmentId?: string | null;
  includeSnoozed: boolean;
  includeAcknowledged: boolean;
}): BuildGroupsResult {
  const sets: SystemIssueSet[] = [];
  for (const [systemId, issues] of issuesBySystem) {
    const visible = filterByEnvironment({ issues, environmentId });
    if (visible.length > 0) {
      sets.push({ systemId, issues: visible, downstream: [] });
    }
  }

  const escalatedAckSystemIds: string[] = [];
  let snoozedCount = 0;
  const groups: TriageGroup[] = [];
  for (const set of foldDownstream({ sets })) {
    const issues = sortIssues({ issues: set.issues });
    const descriptor =
      globalFingerprints.get(set.systemId) ?? fingerprintOf({ issues });
    const summary = summarize({ issues });
    const description = describe.get(set.systemId);

    const ack = acks.get(set.systemId);
    const acknowledgement = activeAcknowledgement({ ack, descriptor });
    if (ack && !acknowledgement) escalatedAckSystemIds.push(set.systemId);
    const snoozedUntil = activeSnooze({
      snooze: snoozes.get(set.systemId),
      descriptor,
      now,
    });

    const downstream = set.downstream.toSorted((a, b) =>
      a.systemId.localeCompare(b.systemId),
    );
    const group: TriageGroup = {
      systemId: set.systemId,
      systemName: description?.name ?? unknownName({ thing: "system" }),
      systemHref: description?.href ?? null,
      ownerTeam: description?.ownerTeam ?? null,
      ownerSource: description?.ownerTeam
        ? (description.ownerSource ?? "owner")
        : null,
      responder: description?.responder ?? null,
      status: summary.status,
      worstSeverity: summary.worstSeverity,
      since: summary.since,
      issues,
      foldedTotal: summary.foldedTotal,
      downstream,
      acknowledgement,
      snoozedUntil,
      fingerprint: hashFingerprint({ fingerprint: descriptor }),
    };

    if (snoozedUntil && !includeSnoozed) {
      snoozedCount++;
      continue;
    }
    if (acknowledgement && !includeAcknowledged) continue;
    groups.push(group);
  }

  return {
    groups: groups.toSorted(compareGroups),
    snoozedCount,
    escalatedAckSystemIds,
  };
}

/** Badge numbers for a set of visible groups: shared with the frontend. */
export { countGroups } from "@checkstack/triage-common";
