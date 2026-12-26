import { describe, expect, test } from "bun:test";
import { formatClockTime } from "@checkstack/ui";
import {
  defaultMaintenanceWindow,
  deriveMaintenanceFieldErrors,
  describeMaintenanceWindow,
  draftFromMaintenance,
  isMaintenanceDraftDirty,
  isMaintenanceFormValid,
  maintenanceEditorIssues,
  maintenanceSaveSummary,
  maintenanceWindowTiming,
  newMaintenanceDraft,
} from "./maintenanceEditor.logic";

const START = new Date("2026-01-01T10:00:00Z");
const END = new Date("2026-01-01T12:00:00Z");

const VALID = {
  title: "DB upgrade",
  selectedSystemCount: 2,
  startAt: START,
  endAt: END,
};

describe("deriveMaintenanceFieldErrors", () => {
  test("returns an empty map for a fully valid form", () => {
    expect(deriveMaintenanceFieldErrors(VALID)).toEqual({});
  });

  test("flags a blank title on the title field", () => {
    expect(deriveMaintenanceFieldErrors({ ...VALID, title: "" })).toEqual({
      title: "Enter a title.",
    });
    expect(deriveMaintenanceFieldErrors({ ...VALID, title: "   " })).toEqual({
      title: "Enter a title.",
    });
  });

  test("flags an empty system selection on the systems field", () => {
    expect(
      deriveMaintenanceFieldErrors({ ...VALID, selectedSystemCount: 0 }),
    ).toEqual({ systems: "Choose at least one system." });
  });

  test("flags a missing start date on the startAt field", () => {
    expect(
      deriveMaintenanceFieldErrors({ ...VALID, startAt: undefined }),
    ).toEqual({ startAt: "Enter a start date." });
  });

  test("flags a missing end date on the endAt field", () => {
    expect(
      deriveMaintenanceFieldErrors({ ...VALID, endAt: undefined }),
    ).toEqual({ endAt: "Enter an end date." });
  });

  test("flags an end that is not strictly after start on the endAt field", () => {
    expect(deriveMaintenanceFieldErrors({ ...VALID, endAt: START })).toEqual({
      endAt: "Enter an end date after the start date.",
    });
    expect(
      deriveMaintenanceFieldErrors({
        ...VALID,
        startAt: END,
        endAt: START,
      }),
    ).toEqual({ endAt: "Enter an end date after the start date." });
  });

  test("does not run the date-order check when the start date is missing", () => {
    expect(
      deriveMaintenanceFieldErrors({
        ...VALID,
        startAt: undefined,
        endAt: START,
      }),
    ).toEqual({ startAt: "Enter a start date." });
  });

  test("reports every failing field at once", () => {
    expect(
      deriveMaintenanceFieldErrors({
        title: "",
        selectedSystemCount: 0,
        startAt: undefined,
        endAt: undefined,
      }),
    ).toEqual({
      title: "Enter a title.",
      systems: "Choose at least one system.",
      startAt: "Enter a start date.",
      endAt: "Enter an end date.",
    });
  });
});

describe("isMaintenanceFormValid", () => {
  test("is true for an empty error map", () => {
    expect(isMaintenanceFormValid({})).toBe(true);
  });

  test("is false when any field carries an error", () => {
    expect(isMaintenanceFormValid({ title: "Enter a title." })).toBe(false);
  });

  test("agrees with the derived map for a valid form", () => {
    expect(isMaintenanceFormValid(deriveMaintenanceFieldErrors(VALID))).toBe(
      true,
    );
  });
});

// Local-time dates: the summary formats in the viewer's zone.
const NOW = new Date(2026, 2, 4, 10, 7);
const clock = (hour: number, minute = 0) =>
  formatClockTime({ value: new Date(2026, 2, 1, hour, minute) });
const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 2, day, hour, minute);

describe("maintenanceEditorIssues", () => {
  test("lists one blocker per field error in page order, anchored on the field", () => {
    const issues = maintenanceEditorIssues({
      errors: deriveMaintenanceFieldErrors({
        title: "",
        selectedSystemCount: 0,
        startAt: START,
        endAt: START,
      }),
    });
    expect(issues).toEqual([
      { section: "what", anchor: "mt-title", message: "Enter a title." },
      {
        section: "when",
        anchor: "mt-end",
        message: "Enter an end date after the start date.",
      },
      {
        section: "systems",
        anchor: "mt-systems",
        message: "Choose at least one system.",
      },
    ]);
  });

  test("is empty for a valid form", () => {
    expect(
      maintenanceEditorIssues({ errors: deriveMaintenanceFieldErrors(VALID) }),
    ).toEqual([]);
  });
});

describe("defaultMaintenanceWindow", () => {
  test("starts at the first quarter hour an hour out and lasts one hour", () => {
    const { startAt, endAt } = defaultMaintenanceWindow({ now: NOW });
    expect(startAt).toEqual(at(4, 11, 15));
    expect(endAt).toEqual(at(4, 12, 15));
  });

  test("keeps an exact quarter hour", () => {
    expect(defaultMaintenanceWindow({ now: at(4, 10, 0) }).startAt).toEqual(
      at(4, 11, 0),
    );
  });
});

describe("isMaintenanceDraftDirty", () => {
  test("a new draft pre-scoped to a system is clean until something changes", () => {
    const baseline = newMaintenanceDraft({ now: NOW, systemIds: ["s1"] });
    expect(isMaintenanceDraftDirty({ draft: { ...baseline }, baseline })).toBe(false);
    expect(
      isMaintenanceDraftDirty({ draft: { ...baseline, title: "x" }, baseline }),
    ).toBe(true);
    expect(
      isMaintenanceDraftDirty({ draft: { ...baseline, systemIds: [] }, baseline }),
    ).toBe(true);
    expect(
      isMaintenanceDraftDirty({ draft: { ...baseline, ownerTeamId: "t1" }, baseline }),
    ).toBe(true);
  });

  test("ignores system order and compares dates by instant", () => {
    const baseline = draftFromMaintenance({
      maintenance: {
        title: "DB",
        description: null,
        startAt: START.toISOString(),
        endAt: END.toISOString(),
        systemIds: ["a", "b"],
        suppressNotifications: true,
      },
    });
    expect(
      isMaintenanceDraftDirty({
        draft: {
          ...baseline,
          systemIds: ["b", "a"],
          startAt: new Date(START.getTime()),
        },
        baseline,
      }),
    ).toBe(false);
    expect(
      isMaintenanceDraftDirty({
        draft: { ...baseline, endAt: new Date(END.getTime() + 1) },
        baseline,
      }),
    ).toBe(true);
  });
});

describe("describeMaintenanceWindow", () => {
  test("names the day relative to today with the length", () => {
    expect(
      describeMaintenanceWindow({ startAt: at(4, 4, 21), endAt: at(4, 5, 21), now: NOW }),
    ).toBe(`Today ${clock(4, 21)} to ${clock(5, 21)} (1 hour)`);
    expect(
      describeMaintenanceWindow({ startAt: at(5, 9), endAt: at(5, 11), now: NOW }),
    ).toBe(`Tomorrow ${clock(9)} to ${clock(11)} (2 hours)`);
  });

  test("names the end day when the window crosses midnight", () => {
    expect(
      describeMaintenanceWindow({ startAt: at(4, 22), endAt: at(5, 2), now: NOW }),
    ).toBe(`Today ${clock(22)} to tomorrow ${clock(2)} (4 hours)`);
  });

  test("uses the date further out", () => {
    expect(
      describeMaintenanceWindow({ startAt: at(10, 9), endAt: at(10, 10), now: NOW }),
    ).toBe(`Tue, Mar 10 ${clock(9)} to ${clock(10)} (1 hour)`);
  });

  test("is undefined without a valid window", () => {
    expect(
      describeMaintenanceWindow({ startAt: at(4, 9), endAt: at(4, 9), now: NOW }),
    ).toBeUndefined();
    expect(
      describeMaintenanceWindow({ startAt: undefined, endAt: at(4, 9), now: NOW }),
    ).toBeUndefined();
  });
});

describe("maintenanceWindowTiming", () => {
  test("places the window relative to now", () => {
    expect(maintenanceWindowTiming({ startAt: at(4, 11), endAt: at(4, 12), now: NOW })).toBe("upcoming");
    expect(maintenanceWindowTiming({ startAt: at(4, 10), endAt: at(4, 12), now: NOW })).toBe("running");
    expect(maintenanceWindowTiming({ startAt: at(4, 8), endAt: at(4, 9), now: NOW })).toBe("ended");
    expect(maintenanceWindowTiming({ startAt: at(4, 9), endAt: at(4, 8), now: NOW })).toBeUndefined();
  });
});

describe("maintenanceSaveSummary", () => {
  test("create: names the window, the systems and who hears about it", () => {
    const draft = {
      ...newMaintenanceDraft({ now: NOW, systemIds: ["s1", "s2"] }),
      title: "DB upgrade",
      suppressNotifications: true,
    };
    expect(maintenanceSaveSummary({ mode: "create", draft, now: NOW })).toEqual([
      `Schedules "DB upgrade" for today ${clock(11, 15)} to ${clock(12, 15)} (1 hour) on 2 systems.`,
      "Alerts about these systems are held back while it runs.",
      "Followers are notified when you save.",
    ]);
  });

  test("says nothing about systems until one is chosen", () => {
    const draft = { ...newMaintenanceDraft({ now: NOW, systemIds: [] }), title: "" };
    expect(maintenanceSaveSummary({ mode: "create", draft, now: NOW })[0]).toBe(
      `Schedules a maintenance window for today ${clock(11, 15)} to ${clock(12, 15)} (1 hour).`,
    );
  });

  test("edit: says followers are not told about an edit", () => {
    const draft = {
      ...newMaintenanceDraft({ now: NOW, systemIds: ["s1"] }),
      title: "",
    };
    const lines = maintenanceSaveSummary({ mode: "edit", draft, now: NOW });
    expect(lines[0]).toBe(
      `Saves a maintenance window for today ${clock(11, 15)} to ${clock(12, 15)} (1 hour) on 1 system.`,
    );
    expect(lines[2]).toContain("not notified");
  });
});
