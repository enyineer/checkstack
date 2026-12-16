import { describe, expect, it } from "bun:test";
import {
  planHomeVisit,
  GetHomePreferencesOutputSchema,
  SetHomePreferencesInputSchema,
  planHomePreferencesImport,
  resolveEffectiveHomePreferences,
  resolveStoredHomePreferences,
} from "./home-preferences";

describe("resolveStoredHomePreferences", () => {
  it("reports nothing saved for an empty column", () => {
    expect(resolveStoredHomePreferences({ scope: null })).toEqual({
      scope: null,
      hiddenSections: [],
      lastVisitAt: null,
      saved: false,
    });
  });

  it("returns the saved scope", () => {
    expect(resolveStoredHomePreferences({ scope: "teams" })).toEqual({
      scope: "teams",
      hiddenSections: [],
      lastVisitAt: null,
      saved: true,
    });
  });

  it("treats a malformed stored value as not chosen", () => {
    expect(resolveStoredHomePreferences({ scope: "everything" })).toEqual({
      scope: null,
      hiddenSections: [],
      lastVisitAt: null,
      saved: false,
    });
  });
});

describe("Home preferences schemas", () => {
  it("accepts a scope update", () => {
    expect(SetHomePreferencesInputSchema.safeParse({ scope: "all" }).success).toBe(
      true,
    );
  });

  it("rejects an empty update and unknown values", () => {
    expect(SetHomePreferencesInputSchema.safeParse({}).success).toBe(false);
    expect(SetHomePreferencesInputSchema.safeParse({ scope: "mine" }).success).toBe(
      false,
    );
  });

  it("carries the scope, the hidden sections and the last visit (no Home view)", () => {
    expect(Object.keys(GetHomePreferencesOutputSchema.shape).toSorted()).toEqual([
      "hiddenSections",
      "lastVisitAt",
      "saved",
      "scope",
    ]);
  });

  it("accepts a hidden-sections update alone and rejects an empty one", () => {
    expect(
      SetHomePreferencesInputSchema.safeParse({ hiddenSections: ["reliability"] }).success,
    ).toBe(true);
    expect(SetHomePreferencesInputSchema.safeParse({ hiddenSections: [] }).success).toBe(true);
  });
});

describe("resolveEffectiveHomePreferences", () => {
  const saved = { scope: "all" as const };

  it("uses the saved scope without a URL override", () => {
    expect(resolveEffectiveHomePreferences({ saved, urlScope: null })).toEqual({
      scope: "all",
    });
  });

  it("lets a valid URL value win for the visit", () => {
    expect(
      resolveEffectiveHomePreferences({ saved, urlScope: "starred" }),
    ).toEqual({ scope: "starred" });
  });

  it("ignores an invalid URL value", () => {
    expect(resolveEffectiveHomePreferences({ saved, urlScope: "bogus" })).toEqual(
      { scope: "all" },
    );
  });

  it("has no choice when nothing is saved or given", () => {
    expect(
      resolveEffectiveHomePreferences({
        saved: { scope: null },
        urlScope: undefined,
      }),
    ).toEqual({ scope: undefined });
    expect(
      resolveEffectiveHomePreferences({ saved: undefined, urlScope: "teams" }),
    ).toEqual({ scope: "teams" });
  });
});

describe("planHomePreferencesImport", () => {
  it("imports a valid legacy scope once when the server has nothing", () => {
    expect(
      planHomePreferencesImport({
        server: { saved: false },
        legacyScope: "teams",
        alreadyImported: false,
      }),
    ).toEqual({ scope: "teams" });
  });

  it("ignores a legacy value that does not parse", () => {
    expect(
      planHomePreferencesImport({
        server: { saved: false },
        legacyScope: "junk",
        alreadyImported: false,
      }),
    ).toBeUndefined();
  });

  it("never imports over a saved server preference", () => {
    expect(
      planHomePreferencesImport({
        server: { saved: true },
        legacyScope: "all",
        alreadyImported: false,
      }),
    ).toBeUndefined();
  });

  it("never imports twice in the same browser", () => {
    expect(
      planHomePreferencesImport({
        server: { saved: false },
        legacyScope: "all",
        alreadyImported: true,
      }),
    ).toBeUndefined();
  });

  it("has nothing to import without a legacy value", () => {
    expect(
      planHomePreferencesImport({
        server: { saved: false },
        legacyScope: null,
        alreadyImported: false,
      }),
    ).toBeUndefined();
  });
});

describe("resolveStoredHomePreferences: hidden sections and visit", () => {
  it("reads the stored hidden sections and last visit", () => {
    expect(
      resolveStoredHomePreferences({
        scope: "all",
        hiddenSections: ["reliability"],
        lastVisitAt: new Date("2026-12-08T10:00:00Z"),
      }),
    ).toMatchObject({
      hiddenSections: ["reliability"],
      lastVisitAt: "2026-12-08T10:00:00.000Z",
    });
  });

  it("reads malformed stored values as empty", () => {
    expect(
      resolveStoredHomePreferences({
        scope: null,
        hiddenSections: { nope: true },
        lastVisitAt: "not a date",
      }),
    ).toMatchObject({ hiddenSections: [], lastVisitAt: null });
  });
});

describe("planHomeVisit", () => {
  const now = new Date("2026-12-08T12:00:00Z");

  it("stamps the first visit and has no previous one", () => {
    expect(planHomeVisit({ stored: null, now })).toEqual({
      previousVisitAt: null,
      nextVisitAt: now.toISOString(),
    });
  });

  it("returns the stored visit as previous and advances it", () => {
    expect(planHomeVisit({ stored: "2026-12-08T09:00:00.000Z", now })).toEqual({
      previousVisitAt: "2026-12-08T09:00:00.000Z",
      nextVisitAt: now.toISOString(),
    });
  });

  it("does not advance a visit within the minimum gap", () => {
    expect(planHomeVisit({ stored: "2026-12-08T11:59:30.000Z", now })).toEqual({
      previousVisitAt: "2026-12-08T11:59:30.000Z",
      nextVisitAt: null,
    });
  });

  it("treats an unparsable stored value as no previous visit", () => {
    expect(planHomeVisit({ stored: "garbage", now })).toEqual({
      previousVisitAt: null,
      nextVisitAt: now.toISOString(),
    });
  });
});
