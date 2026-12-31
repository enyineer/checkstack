import { worstStatus } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import type {
  TriageIssueDraft,
  TriageIssueKindDefinition,
} from "@checkstack/triage-common";
import {
  applyDemotions,
  applyFolding,
  buildGroups,
  compareGroups,
  computeSystemIssues,
  countGroups,
  filterByEnvironment,
  fingerprintOf,
  foldDownstream,
  hashFingerprint,
  isEscalation,
  mergeDrafts,
  type SourceDrafts,
  type StoredAck,
  type StoredSnooze,
  type SystemIssueSet,
} from "./aggregate";
import { TEST_KINDS, testKind } from "./kinds.test-utils";

const draft = (over: Partial<TriageIssueDraft> & { systemId: string }): TriageIssueDraft => ({
  dedupeKey: "k",
  severity: "error",
  title: "t",
  ...over,
});

const src = (
  sourceId: string,
  kind: string,
  drafts: TriageIssueDraft[],
): SourceDrafts => ({ sourceId, kinds: [testKind(kind)], drafts });

const NOW = new Date("2026-12-07T12:00:00Z");

describe("mergeDrafts (rule 1: dedupe)", () => {
  it("collapses the same (source, system, dedupeKey), summing folded counts", () => {
    const issues = mergeDrafts({
      sources: [
        src("healthcheck", "check", [
          draft({ systemId: "a", dedupeKey: "c1", severity: "warn", foldedCount: 2, since: "2026-12-07T10:00:00Z" }),
          draft({ systemId: "a", dedupeKey: "c1", severity: "error", title: "worse", since: "2026-12-07T09:00:00Z" }),
        ]),
      ],
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      id: "healthcheck:a:c1",
      severity: "error",
      title: "worse",
      foldedCount: 3,
      since: "2026-12-07T09:00:00Z",
      tone: "error",
      status: "down",
    });
  });

  it("keeps different keys, systems and sources apart", () => {
    const issues = mergeDrafts({
      sources: [
        src("healthcheck", "check", [
          draft({ systemId: "a", dedupeKey: "c1" }),
          draft({ systemId: "a", dedupeKey: "c2" }),
          draft({ systemId: "b", dedupeKey: "c1" }),
        ]),
        src("slo", "slo", [draft({ systemId: "a", dedupeKey: "c1" })]),
      ],
    });
    expect(issues.map((i) => i.id).toSorted()).toEqual([
      "healthcheck:a:c1",
      "healthcheck:a:c2",
      "healthcheck:b:c1",
      "slo:a:c1",
    ]);
  });

  it("uses the source kind by default, the draft's own kind when set, and defaults", () => {
    const [a, b] = mergeDrafts({
      sources: [
        src("logstream", "log_pattern", [
          draft({ systemId: "a", dedupeKey: "1", severity: "warn" }),
          draft({ systemId: "a", dedupeKey: "2", kind: "metric", severity: "info" }),
        ]),
      ],
    });
    expect(a.kind).toBe("test.log_pattern");
    expect(a.status).toBe("degraded");
    expect(a.foldedCount).toBe(1);
    expect(a.foldedUnit).toBe("alerts");
    expect(a.environmentId).toBeNull();
    expect(b.kind).toBe("metric");
    expect(b.status).toBeNull();
    expect(b.tone).toBe("info");
  });
});

describe("applyDemotions (rule 4)", () => {
  it("demotes check failures during maintenance but never hides them", () => {
    const issues = mergeDrafts({
      sources: [
        src("healthcheck", "check", [draft({ systemId: "a", severity: "error" })]),
        src("maintenance", "maintenance", [
          draft({ systemId: "a", severity: "info", status: "maintenance" }),
        ]),
        src("slo", "slo", [draft({ systemId: "a", severity: "error" })]),
      ],
    });
    const out = applyDemotions({ issues, kinds: TEST_KINDS });
    const check = out.find((i) => i.source === "healthcheck");
    expect(check).toMatchObject({
      severity: "info",
      status: "maintenance",
      expectedDuringMaintenance: true,
    });
    expect(out.find((i) => i.source === "slo")?.severity).toBe("warn");
    expect(out).toHaveLength(3);
  });

  it("changes nothing without a maintenance", () => {
    const issues = mergeDrafts({
      sources: [src("healthcheck", "check", [draft({ systemId: "a" })])],
    });
    expect(applyDemotions({ issues, kinds: TEST_KINDS })).toEqual(issues);
  });
});

describe("applyFolding (rule 2)", () => {
  it("folds check issues into the worst open incident and adds up the alerts", () => {
    const issues = mergeDrafts({
      sources: [
        src("healthcheck", "check", [
          draft({ systemId: "a", dedupeKey: "c1", severity: "error", foldedCount: 2 }),
          draft({ systemId: "a", dedupeKey: "c2", severity: "warn" }),
        ]),
        src("incident", "incident", [
          draft({ systemId: "a", dedupeKey: "i1", severity: "critical", since: "2026-12-07T10:00:00Z" }),
          draft({ systemId: "a", dedupeKey: "i2", severity: "warn" }),
        ]),
        src("slo", "slo", [draft({ systemId: "a", dedupeKey: "o1" })]),
      ],
    });
    const out = applyFolding({ issues, kinds: TEST_KINDS });
    expect(out.map((i) => i.id).toSorted()).toEqual([
      "incident:a:i1",
      "incident:a:i2",
      "slo:a:o1",
    ]);
    const target = out.find((i) => i.id === "incident:a:i1");
    expect(target?.foldedCount).toBe(4);
    expect(target?.foldedUnit).toBe("alerts");
    expect(target?.foldedIssueIds.toSorted()).toEqual([
      "healthcheck:a:c1",
      "healthcheck:a:c2",
    ]);
  });

  it("does not let a minor (info) incident swallow a down check", () => {
    const issues = mergeDrafts({
      sources: [
        src("healthcheck", "check", [draft({ systemId: "a", severity: "error" })]),
        src("incident", "incident", [draft({ systemId: "a", severity: "info" })]),
      ],
    });
    expect(applyFolding({ issues, kinds: TEST_KINDS })).toHaveLength(2);
  });

  it("keeps a down check next to a major incident that only reads degraded", () => {
    // Regression (UX critic H5): a Major incident without a health override
    // reads `degraded`. Folding the `down` check into it turned the system
    // Degraded on Home and the system page while the Systems list said Down,
    // and the failing check vanished from Needs attention.
    const map = computeSystemIssues({
      sources: [
        src("healthcheck", "check", [
          draft({ systemId: "a", dedupeKey: "https", severity: "error" }),
        ]),
        src("incident", "incident", [
          draft({ systemId: "a", dedupeKey: "inc", severity: "error", status: "degraded" }),
        ]),
      ],
    });
    const issues = map.get("a") ?? [];
    expect(issues.map((i) => i.kind).toSorted()).toEqual(["test.check", "test.incident"]);
    expect(worstStatus({ statuses: issues.map((i) => i.status) })).toBe("down");
  });

  it("still folds a degraded check into a degraded major incident", () => {
    const out = applyFolding({
      issues: mergeDrafts({
        sources: [
          src("healthcheck", "check", [draft({ systemId: "a", severity: "warn" })]),
          src("incident", "incident", [
            draft({ systemId: "a", severity: "error", status: "degraded" }),
          ]),
        ],
      }),
      kinds: TEST_KINDS,
    });
    expect(out.map((i) => i.kind)).toEqual(["test.incident"]);
  });
});

describe("computeSystemIssues", () => {
  it("applies maintenance before incident folding, per system", () => {
    const map = computeSystemIssues({
      sources: [
        src("healthcheck", "check", [
          draft({ systemId: "a", severity: "error" }),
          draft({ systemId: "b", severity: "error" }),
        ]),
        src("maintenance", "maintenance", [
          draft({ systemId: "a", severity: "info", status: "maintenance" }),
        ]),
        src("incident", "incident", [draft({ systemId: "a", severity: "warn" })]),
      ],
    });
    // a: demoted check (info) folds into the warn incident; maintenance stays.
    expect(map.get("a")?.map((i) => i.source).toSorted()).toEqual([
      "incident",
      "maintenance",
    ]);
    expect(map.get("b")).toHaveLength(1);
  });
});

describe("filterByEnvironment", () => {
  const issues = mergeDrafts({
    sources: [
      src("healthcheck", "check", [
        draft({ systemId: "a", dedupeKey: "1", environmentId: "prod" }),
        draft({ systemId: "a", dedupeKey: "2", environmentId: "staging" }),
        draft({ systemId: "a", dedupeKey: "3" }),
      ]),
    ],
  });
  it("keeps the environment's issues and env-less ones", () => {
    expect(
      filterByEnvironment({ issues, environmentId: "prod" }).map((i) => i.id),
    ).toEqual(["healthcheck:a:1", "healthcheck:a:3"]);
  });
  it("keeps everything without an environment", () => {
    expect(filterByEnvironment({ issues, environmentId: null })).toHaveLength(3);
  });
});

describe("fingerprints and escalation", () => {
  const issuesOf = (drafts: SourceDrafts[]) => mergeDrafts({ sources: drafts });

  it("is stable regardless of issue order and per-source multiplicity", () => {
    const a = fingerprintOf({
      issues: issuesOf([
        src("slo", "slo", [draft({ systemId: "s", severity: "warn" })]),
        src("healthcheck", "check", [
          draft({ systemId: "s", dedupeKey: "1", severity: "warn" }),
          draft({ systemId: "s", dedupeKey: "2", severity: "error" }),
        ]),
      ]),
    });
    const b = fingerprintOf({
      issues: issuesOf([
        src("healthcheck", "check", [draft({ systemId: "s", dedupeKey: "9", severity: "error" })]),
        src("slo", "slo", [draft({ systemId: "s", severity: "warn" })]),
      ]),
    });
    expect(a).toBe("healthcheck:error|slo:warn");
    expect(a).toBe(b);
    expect(hashFingerprint({ fingerprint: a })).toBe(
      hashFingerprint({ fingerprint: b }),
    );
    expect(hashFingerprint({ fingerprint: a })).toMatch(/^[0-9a-f]{8}$/);
  });

  it("escalates on a new source or a higher severity only", () => {
    expect(isEscalation({ previous: "healthcheck:warn", current: "healthcheck:error" })).toBe(true);
    expect(isEscalation({ previous: "healthcheck:error", current: "healthcheck:error|slo:info" })).toBe(true);
    expect(isEscalation({ previous: "healthcheck:error", current: "healthcheck:warn" })).toBe(false);
    expect(isEscalation({ previous: "healthcheck:error|slo:warn", current: "healthcheck:error" })).toBe(false);
    expect(isEscalation({ previous: "", current: "healthcheck:info" })).toBe(true);
    expect(isEscalation({ previous: "healthcheck:error", current: "" })).toBe(false);
  });
});

describe("foldDownstream (rule 3)", () => {
  const set = (systemId: string, drafts: TriageIssueDraft[], kind: string): SystemIssueSet => ({
    systemId,
    issues: mergeDrafts({ sources: [src(kind, kind, drafts)] }),
    downstream: [],
  });

  it("folds a dependency-only system under its failing upstream", () => {
    const out = foldDownstream({
      sets: [
        set("api", [draft({ systemId: "api" })], "check"),
        set("web", [draft({ systemId: "web", causedBySystemId: "api" })], "dependency"),
      ],
    });
    expect(out.map((s) => s.systemId)).toEqual(["api"]);
    // Folded, but never without a status: other lists show it on its own row.
    expect(out[0].downstream).toEqual([
      { systemId: "web", status: "degraded", since: out[0].issues[0].since },
    ]);
  });

  it("does not fold when the system has its own problem too", () => {
    const web: SystemIssueSet = {
      systemId: "web",
      issues: mergeDrafts({
        sources: [
          src("dependency", "dependency", [draft({ systemId: "web", causedBySystemId: "api" })]),
          src("slo", "slo", [draft({ systemId: "web" })]),
        ],
      }),
      downstream: [],
    };
    const out = foldDownstream({
      sets: [set("api", [draft({ systemId: "api" })], "check"), web],
    });
    expect(out.map((s) => s.systemId).toSorted()).toEqual(["api", "web"]);
  });

  it("does not fold when the upstream is not in the list", () => {
    const out = foldDownstream({
      sets: [set("web", [draft({ systemId: "web", causedBySystemId: "api" })], "dependency")],
    });
    expect(out.map((s) => s.systemId)).toEqual(["web"]);
  });

  it("does not hide both sides of a dependency cycle", () => {
    const out = foldDownstream({
      sets: [
        set("a", [draft({ systemId: "a", causedBySystemId: "b" })], "dependency"),
        set("b", [draft({ systemId: "b", causedBySystemId: "a" })], "dependency"),
      ],
    });
    expect(out.map((s) => s.systemId).toSorted()).toEqual(["a", "b"]);
  });
});

describe("buildGroups", () => {
  const issuesBySystem = computeSystemIssues({
    sources: [
      src("healthcheck", "check", [
        draft({ systemId: "a", dedupeKey: "1", severity: "error", since: "2026-12-07T11:00:00Z" }),
        draft({ systemId: "b", dedupeKey: "1", severity: "warn", since: "2026-12-07T08:00:00Z" }),
        draft({ systemId: "c", dedupeKey: "1", severity: "error", since: "2026-12-07T09:00:00Z" }),
      ]),
      src("slo", "slo", [draft({ systemId: "c", severity: "warn" })]),
    ],
  });
  const globalFingerprints = new Map(
    [...issuesBySystem].map(([id, issues]) => [id, fingerprintOf({ issues })]),
  );
  const describe_ = new Map([
    ["a", { name: "alpha", href: "/catalog/system/a", ownerTeam: { id: "t", name: "Team" } }],
  ]);
  const base = {
    issuesBySystem,
    globalFingerprints,
    describe: describe_,
    acks: new Map<string, StoredAck>(),
    snoozes: new Map<string, StoredSnooze>(),
    now: NOW,
    includeSnoozed: false,
    includeAcknowledged: true,
  };

  it("orders worst first, then more issues, then oldest, and fills group fields", () => {
    const { groups } = buildGroups(base);
    expect(groups.map((g) => g.systemId)).toEqual(["c", "a", "b"]);
    const a = groups.find((g) => g.systemId === "a");
    expect(a).toMatchObject({
      systemName: "alpha",
      systemHref: "/catalog/system/a",
      ownerTeam: { id: "t", name: "Team" },
      status: "down",
      worstSeverity: "error",
      foldedTotal: 1,
      acknowledgement: null,
      snoozedUntil: null,
    });
    // A system with no known name is never shown by its id.
    expect(groups.find((g) => g.systemId === "b")?.systemName).toBe("Unknown system");
  });

  it("an acknowledged group sorts after unacknowledged ones and shows who", () => {
    const acks = new Map<string, StoredAck>([
      ["c", { byUserId: "u", byName: "Nico", at: "2026-12-07T11:30:00Z", note: null, fingerprint: "healthcheck:error|slo:warn" }],
    ]);
    const { groups, escalatedAckSystemIds } = buildGroups({ ...base, acks });
    expect(groups.map((g) => g.systemId)).toEqual(["a", "b", "c"]);
    expect(groups[2].acknowledgement?.byName).toBe("Nico");
    expect(escalatedAckSystemIds).toEqual([]);
  });

  it("an ack clears when the system escalates (new source or worse severity)", () => {
    const acks = new Map<string, StoredAck>([
      ["c", { byUserId: "u", byName: "Nico", at: "x", note: null, fingerprint: "healthcheck:warn" }],
    ]);
    const { groups, escalatedAckSystemIds } = buildGroups({ ...base, acks });
    expect(groups.find((g) => g.systemId === "c")?.acknowledgement).toBeNull();
    expect(escalatedAckSystemIds).toEqual(["c"]);
  });

  it("an ack survives de-escalation (no flapping)", () => {
    const acks = new Map<string, StoredAck>([
      ["b", { byUserId: "u", byName: "Nico", at: "x", note: null, fingerprint: "healthcheck:error" }],
    ]);
    const { groups } = buildGroups({ ...base, acks });
    expect(groups.find((g) => g.systemId === "b")?.acknowledgement).not.toBeNull();
  });

  it("uses the GLOBAL fingerprint, so a viewer seeing fewer sources gets the same ack verdict", () => {
    const acks = new Map<string, StoredAck>([
      ["c", { byUserId: "u", byName: "Nico", at: "x", note: null, fingerprint: "healthcheck:error|slo:warn" }],
    ]);
    // This viewer cannot read the slo source.
    const viewerIssues = new Map([["c", (issuesBySystem.get("c") ?? []).filter((i) => i.source !== "slo")]]);
    const { groups } = buildGroups({ ...base, issuesBySystem: viewerIssues, acks });
    expect(groups[0].acknowledgement).not.toBeNull();
  });

  it("hides acknowledged groups when asked", () => {
    const acks = new Map<string, StoredAck>([
      ["c", { byUserId: "u", byName: "Nico", at: "x", note: null, fingerprint: "healthcheck:error|slo:warn" }],
    ]);
    const { groups } = buildGroups({ ...base, acks, includeAcknowledged: false });
    expect(groups.map((g) => g.systemId)).toEqual(["a", "b"]);
  });

  it("snooze hides a group until it expires or escalates", () => {
    const snoozes = new Map<string, StoredSnooze>([
      ["a", { until: "2026-12-07T13:00:00Z", fingerprint: "healthcheck:error" }],
      ["b", { until: "2026-12-07T11:00:00Z", fingerprint: "healthcheck:warn" }], // expired
      ["c", { until: "2026-12-07T13:00:00Z", fingerprint: "healthcheck:error" }], // escalated (slo new)
    ]);
    const hidden = buildGroups({ ...base, snoozes });
    expect(hidden.groups.map((g) => g.systemId)).toEqual(["c", "b"]);
    expect(hidden.snoozedCount).toBe(1);

    const shown = buildGroups({ ...base, snoozes, includeSnoozed: true });
    expect(shown.groups.find((g) => g.systemId === "a")?.snoozedUntil).toBe(
      "2026-12-07T13:00:00Z",
    );
  });

  it("filters by environment and drops systems left without issues", () => {
    const envIssues = computeSystemIssues({
      sources: [
        src("healthcheck", "check", [
          draft({ systemId: "a", environmentId: "prod" }),
          draft({ systemId: "b", environmentId: "staging" }),
        ]),
      ],
    });
    const { groups } = buildGroups({
      ...base,
      issuesBySystem: envIssues,
      environmentId: "prod",
    });
    expect(groups.map((g) => g.systemId)).toEqual(["a"]);
  });

  it("a neutral-only group has a null status", () => {
    const neutral = computeSystemIssues({
      sources: [src("incident", "incident", [draft({ systemId: "a", severity: "info" })])],
    });
    const { groups } = buildGroups({ ...base, issuesBySystem: neutral });
    expect(groups[0].status).toBeNull();
  });

  it("carries the responder a provider named, next to the owner team", () => {
    const withResponder = new Map([
      [
        "a",
        {
          name: "alpha",
          href: null,
          ownerTeam: { id: "t", name: "Team" },
          responder: { userId: "u1", name: "Ada" },
        },
      ],
    ]);
    const { groups } = buildGroups({ ...base, describe: withResponder });
    const a = groups.find((g) => g.systemId === "a");
    expect(a?.responder).toEqual({ userId: "u1", name: "Ada" });
    expect(a?.ownerTeam).toEqual({ id: "t", name: "Team" });
    expect(groups.find((g) => g.systemId === "b")?.responder).toBeNull();
  });

  it("ties fall back to the system name", () => {
    const tie = computeSystemIssues({
      sources: [
        src("healthcheck", "check", [
          draft({ systemId: "z" }),
          draft({ systemId: "y" }),
        ]),
      ],
    });
    const names = new Map([
      ["z", { name: "aaa", href: null, ownerTeam: null }],
      ["y", { name: "bbb", href: null, ownerTeam: null }],
    ]);
    const { groups } = buildGroups({ ...base, issuesBySystem: tie, describe: names });
    expect(groups.map((g) => g.systemName)).toEqual(["aaa", "bbb"]);
    expect(compareGroups(groups[0], groups[0])).toBe(0);
  });
});

describe("countGroups", () => {
  it("counts unacknowledged groups and the worst status", () => {
    const issuesBySystem = computeSystemIssues({
      sources: [
        src("healthcheck", "check", [
          draft({ systemId: "a", severity: "warn" }),
          draft({ systemId: "b", severity: "error" }),
        ]),
      ],
    });
    const { groups } = buildGroups({
      issuesBySystem,
      globalFingerprints: new Map(),
      describe: new Map(),
      acks: new Map([
        ["b", { byUserId: "u", byName: "n", at: "x", note: null, fingerprint: "healthcheck:error" }],
      ]),
      snoozes: new Map(),
      now: NOW,
      includeSnoozed: false,
      includeAcknowledged: true,
    });
    expect(countGroups({ groups })).toEqual({
      unacknowledged: 1,
      total: 2,
      worstStatus: "down",
    });
    expect(countGroups({ groups: [] })).toEqual({
      unacknowledged: 0,
      total: 0,
      worstStatus: null,
    });
  });
});

describe("issue reference", () => {
  it("carries a draft's reference onto the issue", () => {
    const issues = mergeDrafts({
      sources: [
        src("incident", "incident", [
          draft({ systemId: "s1", dedupeKey: "i1", reference: "INC-208" }),
          draft({ systemId: "s1", dedupeKey: "i2" }),
        ]),
      ],
    });
    expect(issues.map((i) => i.reference)).toEqual(["INC-208", undefined]);
  });
});

describe("contributed kinds drive the rules", () => {
  it("folds and demotes by the declared relations, not by kind names", () => {
    const kinds = new Map<string, TriageIssueKindDefinition>([
      ["alarm", { id: "alarm", label: "Alarm", reason: "Alarm" }],
      [
        "outage",
        { id: "outage", label: "Outage", reason: "Open outage", primaryActionLabel: "Open outage", absorbs: ["alarm"] },
      ],
      ["window", { id: "window", label: "Window", reason: "Window", demotes: ["alarm"], demotedStatus: "maintenance" }],
    ]);
    const source = (kind: string, drafts: TriageIssueDraft[]): SourceDrafts => ({
      sourceId: kind,
      kinds: [kinds.get(kind) ?? { id: kind, label: kind, reason: kind }],
      drafts,
    });
    const folded = computeSystemIssues({
      sources: [
        source("alarm", [draft({ systemId: "a", severity: "warn" })]),
        source("outage", [draft({ systemId: "a", severity: "error" })]),
      ],
    }).get("a");
    expect(folded).toHaveLength(1);
    expect(folded?.[0]).toMatchObject({
      kind: "outage",
      kindLabel: "Outage",
      kindReason: "Open outage",
      primaryActionLabel: "Open outage",
      foldedCount: 2,
    });
    const demoted = computeSystemIssues({
      sources: [
        source("alarm", [draft({ systemId: "a", severity: "error" })]),
        source("window", [draft({ systemId: "a", severity: "info" })]),
      ],
    }).get("a");
    expect(demoted?.find((i) => i.kind === "alarm")).toMatchObject({
      severity: "info",
      status: "maintenance",
      expectedDuringMaintenance: true,
    });
  });

  it("an undeclared draft kind gets the plain fallback words", () => {
    const [issue] = mergeDrafts({
      sources: [src("x", "check", [draft({ systemId: "a", kind: "mystery" })])],
    });
    expect(issue).toMatchObject({ kind: "mystery", kindLabel: "Other", kindReason: "Issue" });
  });
});

describe("problem link and owner source", () => {
  it("an issue keeps its draft's problemHref (and null when the draft says none)", () => {
    const issues = mergeDrafts({
      sources: [
        src("anomaly", "check", [
          draft({ systemId: "a", dedupeKey: "1", problemHref: "/problems/p1" }),
          draft({ systemId: "a", dedupeKey: "2", problemHref: null }),
          draft({ systemId: "a", dedupeKey: "3" }),
        ]),
      ],
    });
    expect(issues.map((i) => i.problemHref)).toEqual(["/problems/p1", null, null]);
  });

  it("a group names where its team came from: owner, editor, or nothing", () => {
    const issuesBySystem = computeSystemIssues({
      sources: [
        src("healthcheck", "check", [
          draft({ systemId: "a" }),
          draft({ systemId: "b" }),
          draft({ systemId: "c" }),
        ]),
      ],
    });
    const team = { id: "t", name: "Team" };
    const { groups } = buildGroups({
      issuesBySystem,
      globalFingerprints: new Map(),
      describe: new Map([
        ["a", { name: "a", href: null, ownerTeam: team, ownerSource: "owner" }],
        ["b", { name: "b", href: null, ownerTeam: team, ownerSource: "editor" }],
        ["c", { name: "c", href: null, ownerTeam: null, ownerSource: null }],
      ]),
      acks: new Map(),
      snoozes: new Map(),
      now: NOW,
      includeSnoozed: false,
      includeAcknowledged: true,
    });
    const bySystem = Object.fromEntries(
      groups.map((g) => [g.systemId, [g.ownerTeam?.name ?? null, g.ownerSource]]),
    );
    expect(bySystem).toEqual({
      a: ["Team", "owner"],
      b: ["Team", "editor"],
      c: [null, null],
    });
  });
});
