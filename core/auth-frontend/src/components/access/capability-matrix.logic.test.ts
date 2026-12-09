import { describe, expect, it } from "bun:test";
import {
  buildCapabilityMatrix,
  describeLock,
  effectiveOf,
  matrixTotals,
  sectionToggleState,
  setSectionSelection,
  toggleCapability,
  type MatrixRow,
  type MatrixSection,
} from "./capability-matrix.logic";
import { TEST_CATALOG } from "./catalog.fixture";

const NONE: ReadonlySet<string> = new Set();

function rowOf(sections: MatrixSection[], id: string): MatrixRow {
  const row = sections.flatMap((s) => s.rows).find((r) => r.capability.id === id);
  if (!row) throw new Error(`no row ${id}`);
  return row;
}

describe("effectiveOf", () => {
  it("closes the selection over requires", () => {
    expect([...effectiveOf({ selected: ["incident.respond"], catalog: TEST_CATALOG })].toSorted()).toEqual([
      "catalog.viewSystems",
      "incident.respond",
      "incident.view",
    ]);
  });
});

describe("buildCapabilityMatrix", () => {
  it("groups capabilities by feature and ticks what the selection holds", () => {
    const sections = buildCapabilityMatrix({
      catalog: TEST_CATALOG,
      selected: new Set(["incident.view"]),
      initialEffective: NONE,
    });
    expect(sections.map((s) => s.title)).toEqual(["Catalog", "Health checks", "Incidents"]);
    expect(rowOf(sections, "incident.view").checked).toBe(true);
    expect(rowOf(sections, "incident.respond").checked).toBe(false);
  });

  it("includes requirements, shows them ticked and locked with the reason", () => {
    const sections = buildCapabilityMatrix({
      catalog: TEST_CATALOG,
      selected: new Set(["incident.respond"]),
      initialEffective: NONE,
    });
    const systems = rowOf(sections, "catalog.viewSystems");
    expect(systems.checked).toBe(true);
    expect(systems.includedByRequires).toBe(true);
    expect(systems.lock).toEqual({
      kind: "required",
      requiredBy: [{ id: "incident.respond", title: "Respond to incidents" }],
    });
    expect(describeLock({ lock: systems.lock! })).toBe(
      'Included because "Respond to incidents" needs it.',
    );
    // The capability that needs others is itself free to untick.
    expect(rowOf(sections, "incident.respond").lock).toBeUndefined();
  });

  it("locks a capability that is also ticked directly while another one needs it", () => {
    const sections = buildCapabilityMatrix({
      catalog: TEST_CATALOG,
      selected: new Set(["incident.view", "incident.respond"]),
      initialEffective: NONE,
    });
    const view = rowOf(sections, "incident.view");
    expect(view.includedByRequires).toBe(false);
    expect(view.lock?.kind).toBe("required");
  });

  it("flags admin-level capabilities", () => {
    const sections = buildCapabilityMatrix({
      catalog: TEST_CATALOG,
      selected: new Set(["incident.manage"]),
      initialEffective: NONE,
    });
    expect(rowOf(sections, "incident.manage").adminLevel).toBe(true);
    expect(matrixTotals({ sections }).adminLevel).toBe(1);
  });

  it("blocks capabilities the admin does not hold, with the missing one named", () => {
    const sections = buildCapabilityMatrix({
      catalog: TEST_CATALOG,
      selected: NONE,
      initialEffective: NONE,
      held: ["catalog.viewSystems.rule", "incident.view.rule"],
    });
    expect(rowOf(sections, "incident.view").lock).toBeUndefined();
    const respond = rowOf(sections, "incident.respond");
    expect(respond.lock).toEqual({
      kind: "escalation",
      missing: [{ id: "incident.respond", title: "Respond to incidents" }],
    });
    expect(describeLock({ lock: respond.lock! })).toContain("you do not hold");
    // manage needs respond, which is missing too.
    expect(rowOf(sections, "incident.manage").lock?.kind).toBe("escalation");
  });

  it("never blocks keeping what the role already holds, and the wildcard holds everything", () => {
    const sections = buildCapabilityMatrix({
      catalog: TEST_CATALOG,
      selected: new Set(["incident.respond"]),
      initialEffective: new Set(["incident.respond", "incident.view", "catalog.viewSystems"]),
      held: [],
    });
    // Ticked rows are never escalation-locked (only the requires lock applies).
    expect(rowOf(sections, "incident.respond").lock).toBeUndefined();
    // Unticking and re-ticking something the role already had is not a gain.
    const reopened = buildCapabilityMatrix({
      catalog: TEST_CATALOG,
      selected: NONE,
      initialEffective: new Set(["incident.view", "catalog.viewSystems"]),
      held: [],
    });
    expect(rowOf(reopened, "incident.view").lock).toBeUndefined();

    const admin = buildCapabilityMatrix({
      catalog: TEST_CATALOG,
      selected: NONE,
      initialEffective: NONE,
      held: ["*"],
    });
    expect(admin.flatMap((s) => s.rows).every((r) => r.lock === undefined)).toBe(true);
  });

  it("does not lock anything while the caller's rules are unknown", () => {
    const sections = buildCapabilityMatrix({
      catalog: TEST_CATALOG,
      selected: NONE,
      initialEffective: NONE,
    });
    expect(sections.flatMap((s) => s.rows).every((r) => r.lock === undefined)).toBe(true);
  });

  it("lists only guest-safe capabilities for the guest role", () => {
    const sections = buildCapabilityMatrix({
      catalog: TEST_CATALOG,
      selected: NONE,
      initialEffective: NONE,
      guestOnly: true,
    });
    const ids = sections.flatMap((s) => s.rows.map((r) => r.capability.id));
    expect(ids).toEqual(["catalog.viewSystems", "healthcheck.viewStatus", "incident.view"]);
  });

  it("locks every row read-only for a built-in preset", () => {
    const sections = buildCapabilityMatrix({
      catalog: TEST_CATALOG,
      selected: new Set(["incident.view"]),
      initialEffective: NONE,
      readOnly: true,
    });
    expect(sections.flatMap((s) => s.rows).every((r) => r.lock?.kind === "read-only")).toBe(true);
  });

  it("filters by search over title, description and feature name", () => {
    const sections = buildCapabilityMatrix({
      catalog: TEST_CATALOG,
      selected: NONE,
      initialEffective: NONE,
      search: "health",
    });
    expect(sections.map((s) => s.title)).toEqual(["Health checks"]);
  });
});

describe("toggleCapability", () => {
  const sections = buildCapabilityMatrix({
    catalog: TEST_CATALOG,
    selected: new Set(["incident.respond"]),
    initialEffective: NONE,
    held: [
      "incident.view.rule",
      "catalog.viewSystems.rule",
      "incident.respond.rule",
      "healthcheck.viewStatus.rule",
    ],
  });

  it("ticks and unticks a free row", () => {
    const row = rowOf(sections, "incident.view");
    // incident.view is required by respond -> locked, so nothing changes.
    const selected = new Set(["incident.respond"]);
    expect(toggleCapability({ selected, row, on: false })).toBe(selected);
    const free = rowOf(sections, "healthcheck.viewStatus");
    expect([...toggleCapability({ selected, row: free, on: true })].toSorted()).toEqual([
      "healthcheck.viewStatus",
      "incident.respond",
    ]);
    const respond = rowOf(sections, "incident.respond");
    expect([...toggleCapability({ selected, row: respond, on: false })]).toEqual([]);
  });

  it("ignores a toggle on an escalation-locked row", () => {
    const manage = rowOf(sections, "incident.manage");
    expect(manage.lock?.kind).toBe("escalation");
    const selected = new Set(["incident.respond"]);
    expect(toggleCapability({ selected, row: manage, on: true })).toBe(selected);
  });
});

describe("section selection", () => {
  const sections = buildCapabilityMatrix({
    catalog: TEST_CATALOG,
    selected: new Set(["healthcheck.viewStatus"]),
    initialEffective: NONE,
  });
  const health = sections.find((s) => s.pluginId === "healthcheck")!;

  it("reports the toggle state of the unlocked rows", () => {
    // viewStatus ticked and edit unticked -> some.
    expect(sectionToggleState({ section: health })).toBe("some");
  });

  it("ticks and clears every free row", () => {
    const all = setSectionSelection({ selected: new Set(), section: health, on: true });
    expect([...all].toSorted()).toEqual(["healthcheck.edit", "healthcheck.viewStatus"]);
    const cleared = setSectionSelection({ selected: all, section: health, on: false });
    expect(cleared.size).toBe(0);
  });

  it("leaves locked rows alone when clearing", () => {
    const withRespond = buildCapabilityMatrix({
      catalog: TEST_CATALOG,
      selected: new Set(["incident.respond", "incident.view"]),
      initialEffective: NONE,
    });
    const incidents = withRespond.find((s) => s.pluginId === "incident")!;
    const cleared = setSectionSelection({
      selected: new Set(["incident.respond", "incident.view"]),
      section: incidents,
      on: false,
    });
    // incident.view is locked (respond needs it) so the bulk clear keeps it;
    // respond is free and goes.
    expect([...cleared]).toEqual(["incident.view"]);
  });
});
