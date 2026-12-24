import { describe, expect, it } from "bun:test";
import {
  buildGuestAreas,
  guestPresetCapabilities,
  guestAccessDirty,
  guestChoiceOf,
  guestDraft,
  matchGuestPreset,
} from "./guest-access.logic";
import { TEST_CATALOG, makeRole } from "./catalog.fixture";

const [published, degraded, overview] = TEST_CATALOG.guestPresets;

function anonymousWith(effective: string[]) {
  return makeRole({
    id: "anonymous",
    name: "Anonymous",
    kind: "anonymous",
    capabilities: { added: effective, removed: [], effective },
  });
}

describe("matchGuestPreset", () => {
  it("is none when guests hold nothing", () => {
    expect(matchGuestPreset({ catalog: TEST_CATALOG, role: anonymousWith([]) })).toEqual({
      kind: "none",
    });
    expect(matchGuestPreset({ catalog: TEST_CATALOG, role: undefined })).toEqual({
      kind: "none",
    });
  });

  it("recognizes a preset by its closed capability set", () => {
    // degraded = viewStatus + its requirement viewSystems
    const state = matchGuestPreset({
      catalog: TEST_CATALOG,
      role: anonymousWith(["catalog.viewSystems", "healthcheck.viewStatus"]),
    });
    expect(state).toEqual({ kind: "preset", preset: degraded! });
    expect(
      matchGuestPreset({
        catalog: TEST_CATALOG,
        role: anonymousWith([
          "catalog.viewSystems",
          "healthcheck.viewStatus",
          "incident.view",
        ]),
      }),
    ).toEqual({ kind: "preset", preset: overview! });
    expect(
      matchGuestPreset({ catalog: TEST_CATALOG, role: anonymousWith(["catalog.viewSystems"]) }),
    ).toEqual({ kind: "preset", preset: published! });
  });

  it("is custom when no preset matches exactly", () => {
    expect(
      matchGuestPreset({
        catalog: TEST_CATALOG,
        role: anonymousWith(["catalog.viewSystems", "incident.view"]),
      }),
    ).toEqual({ kind: "custom" });
  });
});

describe("guest presets", () => {
  it("includes requirements in a preset", () => {
    expect([...guestPresetCapabilities({ preset: overview!, catalog: TEST_CATALOG })].toSorted()).toEqual([
      "catalog.viewSystems",
      "healthcheck.viewStatus",
      "incident.view",
    ]);
  });

  it("applies a preset from nothing, keeping raw rules", () => {
    expect(
      guestDraft({
        choice: degraded!.id,
        selected: new Set(["ignored"]),
        catalog: TEST_CATALOG,
        role: { extraRules: ["a.b.read"] },
      }),
    ).toEqual({
      basePreset: "none",
      addedCapabilities: ["healthcheck.viewStatus"],
      removedCapabilities: [],
      extraRules: ["a.b.read"],
    });
  });

  it("applying no preset clears the capabilities", () => {
    expect(
      guestDraft({ choice: "none", selected: new Set(["x"]), catalog: TEST_CATALOG, role: undefined })
        .addedCapabilities,
    ).toEqual([]);
  });

  it("reads the stored choice back and only calls a real difference a change", () => {
    const role = anonymousWith(["catalog.viewSystems", "healthcheck.viewStatus"]);
    expect(guestChoiceOf({ catalog: TEST_CATALOG, role })).toBe(degraded!.id);
    const draftOf = (choice: string, selected: string[] = []) =>
      guestDraft({ choice, selected: new Set(selected), catalog: TEST_CATALOG, role: undefined });
    const dirty = (draft: ReturnType<typeof draftOf>) =>
      guestAccessDirty({ draft, catalog: TEST_CATALOG, role });
    expect(dirty(draftOf(degraded!.id))).toBe(false);
    expect(dirty(draftOf("custom", ["healthcheck.viewStatus"]))).toBe(false);
    expect(dirty(draftOf("none"))).toBe(true);
  });
});

describe("buildGuestAreas", () => {
  it("lists what guests can open by feature", () => {
    const areas = buildGuestAreas({
      catalog: TEST_CATALOG,
      effectiveIds: ["incident.view", "catalog.viewSystems"],
    });
    expect(areas.map((a) => a.title)).toEqual(["Catalog", "Incidents"]);
    expect(areas[1]!.capabilities[0]!.title).toBe("View incidents");
  });

  it("is empty when guests hold nothing", () => {
    expect(buildGuestAreas({ catalog: TEST_CATALOG, effectiveIds: [] })).toEqual([]);
  });
});
