import type {
  GetIssuesOutput,
  TriageGroup,
  TriageIssue,
  TriageSpanningIssue,
} from "@checkstack/triage-common";

/** Test fixtures for Home's triage table (tests only). */

export const FIXTURE_NOW = new Date("2026-12-08T12:00:00Z");

export const minutesAgo = (minutes: number): string =>
  new Date(FIXTURE_NOW.getTime() - minutes * 60_000).toISOString();

export const makeIssue = (overrides: Partial<TriageIssue> = {}): TriageIssue => ({
  id: "healthcheck:s1:c1",
  systemId: "s1",
  environmentId: null,
  problemHref: null,
  source: "healthcheck",
  kind: "check",
  kindLabel: "Check",
  kindReason: "Failing check",
  severity: "error",
  tone: "error",
  status: "down",
  title: "HTTP check",
  since: minutesAgo(34),
  foldedCount: 1,
  foldedUnit: "alerts",
  foldedIssueIds: [],
  expectedDuringMaintenance: false,
  ...overrides,
});

export const makeGroup = (overrides: Partial<TriageGroup> = {}): TriageGroup => ({
  systemId: "s1",
  systemName: "checkout-api",
  systemHref: "/systems/s1",
  ownerTeam: { id: "t1", name: "Payments" },
  ownerSource: "owner",
  status: "down",
  worstSeverity: "critical",
  since: minutesAgo(34),
  issues: [makeIssue()],
  foldedTotal: 1,
  downstreamSystemIds: [],
  acknowledgement: null,
  snoozedUntil: null,
  fingerprint: "f",
  ...overrides,
});

/** An incident as Home gets it: once, with the systems it covers. */
export const makeSpanning = (
  overrides: Partial<TriageSpanningIssue> = {},
): TriageSpanningIssue => ({
  id: "incident:inc-2",
  source: "incident",
  kind: "incident",
  kindLabel: "Incident",
  severity: "critical",
  severityLabel: "Critical",
  status: "down",
  title: "Checkout is failing",
  reference: "INC-2",
  since: minutesAgo(44),
  updatedAt: minutesAgo(5),
  href: "/incident/inc-2",
  actionLabel: "View incident",
  systems: [{ id: "s1", name: "checkout-api" }],
  systemCount: 1,
  inScope: true,
  acknowledgement: null,
  ...overrides,
});

export const makeAcknowledgement = (
  overrides: Partial<NonNullable<TriageGroup["acknowledgement"]>> = {},
): NonNullable<TriageGroup["acknowledgement"]> => ({
  byUserId: "u1",
  byName: "Alex Rivera",
  at: minutesAgo(44),
  note: null,
  ...overrides,
});

export const makeIssuesOutput = (
  overrides: Partial<GetIssuesOutput> = {},
): GetIssuesOutput => ({
  groups: [],
  spanningIssues: [],
  healthy: { count: 18, noData: 0 },
  totals: { issues: 0, systems: 0, folded: 0 },
  snoozed: 0,
  scope: "all",
  availableScopes: [{ id: "all", label: "All", order: 1000 }],
  scopeInfo: { id: "all", label: "All", summary: "Showing all systems" },
  checkedSources: ["healthcheck"],
  earlySignals: null,
  outsideScope: null,
  inaccessibleSources: [],
  failedSources: [],
  generatedAt: FIXTURE_NOW.toISOString(),
  systemStatuses: {},
  ...overrides,
});
