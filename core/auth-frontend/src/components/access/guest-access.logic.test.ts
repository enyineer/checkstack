import { describe, expect, it } from "bun:test";
import {
  buildGuestAreas,
  guestPresetCapabilities,
  guestPresetDraft,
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

  it("recognises a preset by its closed capability set", () => {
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
      guestPresetDraft({ preset: degraded, role: { extraRules: ["a.b.read"] } }),
    ).toEqual({
      basePreset: "none",
      addedCapabilities: ["healthcheck.viewStatus"],
      removedCapabilities: [],
      extraRules: ["a.b.read"],
    });
  });

  it("applying no preset clears the capabilities", () => {
    expect(guestPresetDraft({ preset: undefined, role: undefined }).addedCapabilities).toEqual([]);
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
