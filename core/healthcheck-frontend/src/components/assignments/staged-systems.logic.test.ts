import { describe, expect, it } from "bun:test";
import { INHERITABLE_ASSIGNMENT_FIELDS, type StateThresholds } from "@checkstack/healthcheck-common";
import {
  NO_STAGED_SYSTEMS,
  associateBody,
  describeStagedSystems,
  environmentSlices,
  locationCount,
  newRow,
  overrideLabel,
  rowFromServer,
  setInherited,
  stageAdd,
  stageRemove,
  stageRow,
  stagedSystemRows,
  systemWrites,
  unstageSaved,
  type AssignmentRow,
} from "./staged-systems.logic";

const server: AssignmentRow[] = [
  rowFromServer({
    systemId: "s1",
    systemName: "Payments",
    enabled: true,
    recoverySeconds: null,
    includeLocal: true,
    retentionConfig: null,
    inheritedFields: [...INHERITABLE_ASSIGNMENT_FIELDS],
  }),
  rowFromServer({
    systemId: "s2",
    systemName: "Billing",
    enabled: true,
    stateThresholds: { mode: "consecutive", degraded: { minFailureCount: 1 }, unhealthy: { minFailureCount: 3 } },
    recoverySeconds: null,
    includeLocal: true,
    retentionConfig: null,
    inheritedFields: ["recovery", "locations", "environments", "notifications", "retention"],
  }),
];

describe("staged systems", () => {
  it("resolves inherited settings from the CURRENT check defaults", () => {
    const rows = stagedSystemRows({
      server,
      staged: NO_STAGED_SYSTEMS,
      defaults: { includeLocal: false, satelliteIds: ["sat"], environmentIds: [] },
    });
    expect(rows.map((view) => view.row.systemName)).toEqual(["Billing", "Payments"]);
    const payments = rows.find((view) => view.row.systemId === "s1");
    expect(payments?.row.includeLocal).toBe(false);
    expect(payments?.row.satelliteIds).toEqual(["sat"]);
    expect(payments?.row.environmentIds).toEqual([]);
    expect(payments?.unsaved).toBe(false);
    expect(rows.find((view) => view.row.systemId === "s2")?.overrides).toEqual(["thresholds"]);
  });

  it("marks a system Unsaved while its sheet holds unsaved plugin sections", () => {
    const rows = stagedSystemRows({
      server,
      staged: NO_STAGED_SYSTEMS,
      defaults: {},
      dirtySystemIds: new Set(["s1"]),
    });
    expect(rows.map((view) => [view.row.systemId, view.unsaved])).toEqual([
      ["s2", false],
      ["s1", true],
    ]);
  });

  it("stages adds, removals and edits; re-adding a removed system unstages the removal", () => {
    let staged = stageAdd({ staged: NO_STAGED_SYSTEMS, server, systemId: "s3", systemName: "Search" });
    staged = stageRemove({ staged, server, systemId: "s1" });
    let views = stagedSystemRows({ server, staged, defaults: {} });
    expect(views.map((view) => [view.row.systemId, view.isNew, view.unsaved])).toEqual([
      ["s2", false, false],
      ["s3", true, true],
    ]);
    staged = stageAdd({ staged, server, systemId: "s1", systemName: "Payments" });
    expect(staged.removed).toEqual([]);
    staged = stageRemove({ staged, server, systemId: "s3" });
    views = stagedSystemRows({ server, staged, defaults: {} });
    expect(views.map((view) => view.row.systemId)).toEqual(["s2", "s1"]);
  });

  it("edits from the raw row, so toggling a system off and on again is no change", () => {
    const defaults = { includeLocal: false, satelliteIds: ["sat"] };
    const view = stagedSystemRows({ server, staged: NO_STAGED_SYSTEMS, defaults })[1]!;
    expect(view.row.includeLocal).toBe(false);
    expect(view.raw.includeLocal).toBe(true);
    let staged = stageRow({ staged: NO_STAGED_SYSTEMS, server, row: { ...view.raw, enabled: false } });
    staged = stageRow({ staged, server, row: { ...view.raw, enabled: true } });
    expect(staged.rows).toEqual({});
    expect(stagedSystemRows({ server, staged, defaults })[1]?.unsaved).toBe(false);
  });

  it("unstages an edit that returns to the server value", () => {
    const base = server[0]!;
    let staged = stageRow({ staged: NO_STAGED_SYSTEMS, server, row: { ...base, enabled: false } });
    expect(Object.keys(staged.rows)).toEqual(["s1"]);
    staged = stageRow({ staged, server, row: { ...base } });
    expect(staged.rows).toEqual({});
  });

  it("overrides a setting with its current effective value and follows the default again", () => {
    const base = server[0]!;
    const overridden = setInherited({
      row: base,
      field: "locations",
      inherit: false,
      defaults: { includeLocal: false, satelliteIds: ["sat"] },
    });
    expect(overridden.inherited).not.toContain("locations");
    expect(overridden.satelliteIds).toEqual(["sat"]);
    expect(overridden.includeLocal).toBe(false);
    const thresholds = setInherited({ row: base, field: "thresholds", inherit: false, defaults: {} });
    expect(thresholds.stateThresholds?.mode).toBe("consecutive");
    const back = setInherited({ row: overridden, field: "locations", inherit: true, defaults: {} });
    expect(back.inherited).toEqual([...INHERITABLE_ASSIGNMENT_FIELDS]);
  });

  it("labels overrides", () => {
    expect(overrideLabel([])).toBe("Same as check");
    expect(overrideLabel(["thresholds"])).toBe("1 override");
    expect(overrideLabel(["thresholds", "retention"])).toBe("2 overrides");
  });
});

describe("system writes", () => {
  it("sends overrides as values and the rest by inherit", () => {
    const body = associateBody({ row: server[1]!, configurationId: "c1" });
    expect(body.inherit).toEqual(["recovery", "locations", "environments", "notifications", "retention"]);
    expect(body.stateThresholds?.mode).toBe("consecutive");
    expect(body).not.toHaveProperty("satelliteIds");
    expect(body).not.toHaveProperty("environmentIds");
  });

  it("keeps the all-environments null distinct from not sending the field", () => {
    const row = { ...newRow({ systemId: "s9", systemName: "X" }), inherited: [] };
    expect(associateBody({ row, configurationId: "c" }).environmentIds).toBeNull();
  });

  it("writes removals, then new and changed systems with a retention override after its associate", () => {
    let staged = stageRemove({ staged: NO_STAGED_SYSTEMS, server, systemId: "s2" });
    staged = stageAdd({ staged, server, systemId: "s3", systemName: "Search" });
    const retained = setInherited({ row: server[0]!, field: "retention", inherit: false, defaults: {} });
    staged = stageRow({ staged, server, row: { ...retained, retentionConfig: { rawRetentionDays: 3, hourlyRetentionDays: 30, dailyRetentionDays: 365 } } });
    const writes = systemWrites({ server, staged, configurationId: "c1" });
    expect(writes.map((write) => [write.kind, write.systemId])).toEqual([
      ["disassociate", "s2"],
      ["associate", "s1"],
      ["associate", "s3"],
    ]);
    const payments = writes[1];
    expect(payments?.kind === "associate" && payments.retention?.rawRetentionDays).toBe(3);
    expect(payments?.kind === "associate" && payments.body.inherit).not.toContain("retention");
    expect(describeStagedSystems({ server, staged })).toEqual([
      "Remove Billing.",
      "Change the settings of Payments: own data retention.",
      "Add Search.",
    ]);
  });

  it("sends the environments of a satellite only when they were changed", () => {
    const stored: AssignmentRow = { ...server[0]!, satelliteEnvironmentIds: { sat: ["prod"] } };
    const bodyOf = (change: Partial<AssignmentRow>) => {
      const rows = [stored];
      const staged = stageRow({ staged: NO_STAGED_SYSTEMS, server: rows, row: { ...stored, ...change } });
      const [write] = systemWrites({ server: rows, staged, configurationId: "c1" });
      return write?.kind === "associate" ? write.body : undefined;
    };
    const paused = bodyOf({ enabled: false });
    expect(paused?.enabled).toBe(false);
    expect(paused).not.toHaveProperty("satelliteEnvironmentIds");
    expect(bodyOf({ satelliteEnvironmentIds: {} })?.satelliteEnvironmentIds).toEqual({});
  });

  it("writes nothing for unchanged systems", () => {
    expect(systemWrites({ server, staged: NO_STAGED_SYSTEMS, configurationId: "c1" })).toEqual([]);
  });
});

describe("cost inputs", () => {
  it("counts environment slices and locations", () => {
    expect(environmentSlices({ environmentIds: null, systemEnvironmentIds: ["a", "b", "c"] })).toBe(3);
    expect(environmentSlices({ environmentIds: null, systemEnvironmentIds: [] })).toBe(1);
    expect(environmentSlices({ environmentIds: [], systemEnvironmentIds: ["a"] })).toBe(1);
    expect(environmentSlices({ environmentIds: ["a", "x"], systemEnvironmentIds: ["a", "b"] })).toBe(1);
    expect(locationCount({ includeLocal: true, satelliteIds: ["s"] })).toBe(2);
  });
});

describe("describeStagedSystems", () => {
  it("names each system's own settings, so the summary matches what is saved", () => {
    const added = stageAdd({ staged: NO_STAGED_SYSTEMS, server, systemId: "s3", systemName: "Test 2" });
    const own = setInherited({ row: added.rows.s3!, field: "thresholds", inherit: false, defaults: {} });
    const row: AssignmentRow = {
      ...own,
      stateThresholds: { mode: "consecutive", degraded: { minFailureCount: 3 }, unhealthy: { minFailureCount: 6 } },
    };
    const staged = stageRow({ staged: added, server, row });
    expect(describeStagedSystems({ server, staged, intervalSeconds: 60 })).toEqual([
      "Add Test 2: own alerting (Degraded after 3 failed runs in a row, about 3 minutes; Down after 6, about 6 minutes).",
    ]);
  });

  it("starts from the thresholds of the check type when none are set", () => {
    const atOnce: StateThresholds = {
      mode: "consecutive",
      degraded: { minFailureCount: 1 },
      unhealthy: { minFailureCount: 1 },
    };
    const added = stageAdd({ staged: NO_STAGED_SYSTEMS, server, systemId: "s3", systemName: "Test 2" });
    const own = setInherited({
      row: added.rows.s3!,
      field: "thresholds",
      inherit: false,
      defaults: {},
      strategyThresholds: atOnce,
    });
    expect(own.stateThresholds).toEqual(atOnce);
  });

  it("says when an added system is paused or runs from its own locations", () => {
    const added = stageAdd({ staged: NO_STAGED_SYSTEMS, server, systemId: "s3", systemName: "Test 2" });
    const own = setInherited({ row: added.rows.s3!, field: "locations", inherit: false, defaults: {} });
    const staged = stageRow({
      staged: added,
      server,
      row: { ...own, enabled: false, includeLocal: false, satelliteIds: ["sat"] },
    });
    expect(describeStagedSystems({ server, staged, satelliteName: () => "Frankfurt" })).toEqual([
      "Add Test 2: paused; runs from Frankfurt.",
    ]);
  });
});

describe("unstageSaved", () => {
  const paused = (row: AssignmentRow): AssignmentRow => ({ ...row, enabled: false });
  const [s1, s2] = server as [AssignmentRow, AssignmentRow];
  const added = newRow({ systemId: "s3", systemName: "New" });
  const sent = { rows: { s1: paused(s1), s3: added }, removed: ["s2"] };
  const savedSystemIds = new Set(["s1", "s2", "s3"]);
  const after = (current: typeof sent) =>
    unstageSaved({ current, sent, server, savedSystemIds });

  it("clears what was written and keeps what failed", () => {
    expect(after(sent)).toEqual(NO_STAGED_SYSTEMS);
    expect(
      unstageSaved({ current: sent, sent, server, savedSystemIds: new Set(["s1"]) }),
    ).toEqual({ rows: { s3: added }, removed: ["s2"] });
  });

  it("keeps what was changed while the save ran", () => {
    const later = { ...paused(s1), includeLocal: false };
    expect(after({ rows: { s1: later, s3: paused(added) }, removed: ["s2"] })).toEqual({
      rows: { s1: later, s3: paused(added) },
      removed: [],
    });
  });

  it("keeps an undo and a removal made while the save ran", () => {
    // s1 back to what it was, the new s3 taken off, the removed s2 put back.
    expect(after({ rows: {} as typeof sent.rows, removed: [] })).toEqual({
      rows: { s1, s2 },
      removed: ["s3"],
    });
  });
});
