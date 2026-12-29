import { describe, expect, it } from "bun:test";
import {
  createDraftFromPreset,
  createIncidentInput,
  editDraftFromIncident,
  incidentCreateHref,
  incidentEditorIssues,
  incidentSaveSummary,
  isIncidentDraftDirty,
  parseHealthChoice,
  readIncidentCreatePreset,
  systemsSectionSummary,
  updateIncidentInput,
  whatSectionSummary,
  systemPickAction,
} from "./incidentEditor.logic";

const empty = createDraftFromPreset({ preset: {} });

describe("createDraftFromPreset", () => {
  it("defaults to a major incident with nothing selected", () => {
    expect(empty).toEqual({
      title: "",
      description: "",
      severity: "major",
      healthOverride: "none",
      systemIds: [],
      suppressNotifications: false,
      ownerTeamId: null,
    });
  });

  it("seeds the preset's title, severity and systems", () => {
    const draft = createDraftFromPreset({
      preset: { title: "Payments degraded", severity: "critical", systemIds: ["a"] },
    });
    expect(draft.title).toBe("Payments degraded");
    expect(draft.severity).toBe("critical");
    expect(draft.systemIds).toEqual(["a"]);
  });
});

describe("editDraftFromIncident", () => {
  it("maps a missing description and override to the editor's defaults", () => {
    const draft = editDraftFromIncident({
      incident: {
        title: "API down",
        description: null,
        severity: "minor",
        healthOverride: null,
        systemIds: ["s1"],
        suppressNotifications: true,
      },
    });
    expect(draft.description).toBe("");
    expect(draft.healthOverride).toBe("none");
    expect(draft.suppressNotifications).toBe(true);
  });
});

describe("isIncidentDraftDirty", () => {
  const baseline = createDraftFromPreset({
    preset: { title: "Payments degraded", severity: "critical", systemIds: ["b", "a"] },
  });

  it("is clean while the draft still shows its baseline (systems in any order)", () => {
    expect(
      isIncidentDraftDirty({ baseline, draft: { ...baseline, systemIds: ["a", "b"] } }),
    ).toBe(false);
  });

  it("ignores whitespace-only edits", () => {
    expect(
      isIncidentDraftDirty({ baseline, draft: { ...baseline, title: "Payments degraded  " } }),
    ).toBe(false);
  });

  it("is dirty for any changed field", () => {
    expect(isIncidentDraftDirty({ baseline, draft: { ...baseline, severity: "major" } })).toBe(true);
    expect(isIncidentDraftDirty({ baseline, draft: { ...baseline, systemIds: ["a"] } })).toBe(true);
    expect(isIncidentDraftDirty({ baseline, draft: { ...baseline, description: "x" } })).toBe(true);
    expect(
      isIncidentDraftDirty({ baseline, draft: { ...baseline, healthOverride: "degraded" } }),
    ).toBe(true);
    expect(
      isIncidentDraftDirty({ baseline, draft: { ...baseline, suppressNotifications: true } }),
    ).toBe(true);
    expect(isIncidentDraftDirty({ baseline, draft: { ...baseline, ownerTeamId: "t1" } })).toBe(true);
  });
});

describe("incidentEditorIssues", () => {
  it("names the title and the systems, in page order, with their field anchors", () => {
    expect(incidentEditorIssues({ draft: { title: " ", systemIds: [] } })).toEqual([
      { section: "what", anchor: "incident-title", message: "Enter a title." },
      {
        section: "systems",
        anchor: "incident-systems",
        message: "Choose at least one system.",
      },
    ]);
  });

  it("has no issues for a titled incident with a system", () => {
    expect(incidentEditorIssues({ draft: { title: "API down", systemIds: ["s1"] } })).toEqual([]);
  });
});

describe("systemsSectionSummary", () => {
  it("describes the count and the health choice", () => {
    expect(systemsSectionSummary({ systemCount: 0, healthOverride: "none" })).toBe(
      "No systems selected",
    );
    expect(systemsSectionSummary({ systemCount: 1, healthOverride: "none" })).toBe(
      "1 system, health as measured",
    );
    expect(systemsSectionSummary({ systemCount: 3, healthOverride: "unhealthy" })).toBe(
      "3 systems, shown as down",
    );
  });
});

describe("incidentSaveSummary", () => {
  it("states what a create does, including the override, pause and linked problem", () => {
    const draft = {
      ...empty,
      title: "API down",
      severity: "critical" as const,
      systemIds: ["a", "b"],
      healthOverride: "degraded" as const,
      suppressNotifications: true,
    };
    expect(incidentSaveSummary({ mode: "create", draft, fromProblemCount: 1 })).toEqual([
      "Reports a critical incident affecting 2 systems.",
      "Shows the systems as degraded until it is resolved.",
      "Alerts about the systems are held back while it is open.",
      "Links the problem it was opened from.",
    ]);
  });

  it("says nothing about systems until one is chosen", () => {
    const draft = { ...empty, severity: "minor" as const, systemIds: [] };
    expect(incidentSaveSummary({ mode: "create", draft, fromProblemCount: 0 })).toEqual([
      "Reports an informational incident.",
    ]);
    expect(incidentSaveSummary({ mode: "edit", draft, fromProblemCount: 0 })).toEqual([
      "Saves the incident as informational.",
    ]);
  });

  it("uses the presented severity word for an edit", () => {
    expect(
      incidentSaveSummary({
        mode: "edit",
        draft: { ...empty, severity: "minor", systemIds: ["a"] },
        fromProblemCount: 0,
      }),
    ).toEqual(["Saves the incident as informational, affecting 1 system."]);
  });
});

describe("mutation inputs", () => {
  const draft = {
    ...empty,
    title: "  API down ",
    systemIds: ["a"],
    ownerTeamId: "t1",
  };

  it("builds the create input with the owning team and linked problems", () => {
    expect(createIncidentInput({ draft, fromProblemIds: ["p1"] })).toEqual({
      title: "API down",
      description: "",
      severity: "major",
      healthOverride: null,
      suppressNotifications: false,
      systemIds: ["a"],
      teamId: "t1",
      fromProblemIds: ["p1"],
    });
    expect(createIncidentInput({ draft: empty, fromProblemIds: [] })).toMatchObject({
      teamId: undefined,
      fromProblemIds: undefined,
    });
  });

  it("builds the update input without team or problems", () => {
    expect(
      updateIncidentInput({ id: "i1", draft: { ...draft, healthOverride: "unhealthy" } }),
    ).toEqual({
      id: "i1",
      title: "API down",
      // Cleared, not left as it was.
      description: null,
      severity: "major",
      healthOverride: "unhealthy",
      suppressNotifications: false,
      systemIds: ["a"],
    });
  });
});

describe("create link and prefill", () => {
  it("links the bare create page", () => {
    expect(incidentCreateHref()).toBe("/incidents/new");
  });

  it("round-trips a full preset through the URL", () => {
    const preset = {
      title: "Payments degraded",
      severity: "critical" as const,
      systemIds: ["s 1", "s2"],
      fromProblemIds: ["p1"],
    };
    const href = incidentCreateHref(preset);
    expect(href.startsWith("/incidents/new?")).toBe(true);
    const searchParams = new URL(href, "http://x").searchParams;
    expect(readIncidentCreatePreset({ searchParams })).toEqual(preset);
  });

  it("accepts the legacy systemId and drops unknown or blank values", () => {
    const searchParams = new URLSearchParams(
      "systemId=s1&system=s1&severity=apocalyptic&title=%20&problem=",
    );
    expect(readIncidentCreatePreset({ searchParams })).toEqual({ systemIds: ["s1"] });
  });
});

describe("parseHealthChoice", () => {
  it("parses the override or falls back to none", () => {
    expect(parseHealthChoice("degraded")).toBe("degraded");
    expect(parseHealthChoice("unhealthy")).toBe("unhealthy");
    expect(parseHealthChoice("none")).toBe("none");
    expect(parseHealthChoice("bogus")).toBe("none");
  });
});

describe("whatSectionSummary", () => {
  it("quotes the title once there is one", () => {
    expect(whatSectionSummary({ severityLabel: "Major", title: " Checkout down " })).toBe(
      "Major: Checkout down",
    );
  });

  it("never says Untitled before a title exists", () => {
    const text = whatSectionSummary({ severityLabel: "Major", title: "  " });
    expect(text).toBe("Major incident, no title yet");
    expect(text.toLowerCase()).not.toContain("untitled");
  });
});

describe("systemPickAction", () => {
  it("offers a team responder the systems the save accepts", () => {
    // `createIncident` checks Respond on each system, `updateIncident` Manage.
    expect(systemPickAction({ mode: "create", allowGlobal: false })).toBe("operate");
    expect(systemPickAction({ mode: "edit", allowGlobal: false })).toBe("manage");
  });

  it("offers every readable system with the global rule", () => {
    expect(systemPickAction({ mode: "create", allowGlobal: true })).toBe("read");
    expect(systemPickAction({ mode: "edit", allowGlobal: true })).toBe("read");
  });
});
