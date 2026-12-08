import { describe, expect, it } from "bun:test";
import {
  SetHomePreferencesInputSchema,
  planHomePreferencesImport,
  resolveEffectiveHomePreferences,
  resolveStoredHomePreferences,
} from "./home-preferences";

describe("resolveStoredHomePreferences", () => {
  it("reports nothing saved for empty columns", () => {
    expect(resolveStoredHomePreferences({ view: null, scope: null })).toEqual({
      view: null,
      scope: null,
      saved: false,
    });
  });

  it("returns saved values", () => {
    expect(
      resolveStoredHomePreferences({ view: "dashboard", scope: "teams" }),
    ).toEqual({ view: "dashboard", scope: "teams", saved: true });
  });

  it("treats a malformed stored value as not chosen", () => {
    expect(
      resolveStoredHomePreferences({ view: "Bad View!", scope: "everything" }),
    ).toEqual({ view: null, scope: null, saved: false });
    expect(
      resolveStoredHomePreferences({ view: "triage", scope: "nope" }),
    ).toEqual({ view: "triage", scope: null, saved: true });
  });
});

describe("SetHomePreferencesInputSchema", () => {
  it("accepts a partial update", () => {
    expect(SetHomePreferencesInputSchema.safeParse({ view: "triage" }).success).toBe(
      true,
    );
    expect(SetHomePreferencesInputSchema.safeParse({ scope: "all" }).success).toBe(
      true,
    );
  });

  it("rejects an empty update and unknown values", () => {
    expect(SetHomePreferencesInputSchema.safeParse({}).success).toBe(false);
    expect(SetHomePreferencesInputSchema.safeParse({ scope: "mine" }).success).toBe(
      false,
    );
    expect(SetHomePreferencesInputSchema.safeParse({ view: "A b" }).success).toBe(
      false,
    );
  });
});

describe("resolveEffectiveHomePreferences", () => {
  const saved = { view: "dashboard", scope: "all" as const };

  it("uses the saved values without a URL override", () => {
    expect(
      resolveEffectiveHomePreferences({ saved, urlView: null, urlScope: null }),
    ).toEqual({ view: "dashboard", scope: "all" });
  });

  it("lets a valid URL value win for the visit", () => {
    expect(
      resolveEffectiveHomePreferences({
        saved,
        urlView: "triage",
        urlScope: "starred",
      }),
    ).toEqual({ view: "triage", scope: "starred" });
  });

  it("ignores an invalid URL value", () => {
    expect(
      resolveEffectiveHomePreferences({
        saved,
        urlView: "",
        urlScope: "bogus",
      }),
    ).toEqual({ view: "dashboard", scope: "all" });
  });

  it("has no choice when nothing is saved or given", () => {
    expect(
      resolveEffectiveHomePreferences({
        saved: { view: null, scope: null },
        urlView: undefined,
        urlScope: undefined,
      }),
    ).toEqual({ view: undefined, scope: undefined });
    expect(
      resolveEffectiveHomePreferences({
        saved: undefined,
        urlView: null,
        urlScope: "teams",
      }),
    ).toEqual({ view: undefined, scope: "teams" });
  });
});

describe("planHomePreferencesImport", () => {
  it("imports valid legacy values once when the server has nothing", () => {
    expect(
      planHomePreferencesImport({
        server: { saved: false },
        legacyView: "dashboard",
        legacyScope: "teams",
        alreadyImported: false,
      }),
    ).toEqual({ view: "dashboard", scope: "teams" });
  });

  it("imports only the values that parse", () => {
    expect(
      planHomePreferencesImport({
        server: { saved: false },
        legacyView: null,
        legacyScope: "starred",
        alreadyImported: false,
      }),
    ).toEqual({ scope: "starred" });
    expect(
      planHomePreferencesImport({
        server: { saved: false },
        legacyView: "triage",
        legacyScope: "junk",
        alreadyImported: false,
      }),
    ).toEqual({ view: "triage" });
  });

  it("never imports over a saved server preference", () => {
    expect(
      planHomePreferencesImport({
        server: { saved: true },
        legacyView: "dashboard",
        legacyScope: "all",
        alreadyImported: false,
      }),
    ).toBeUndefined();
  });

  it("never imports twice in the same browser", () => {
    expect(
      planHomePreferencesImport({
        server: { saved: false },
        legacyView: "dashboard",
        legacyScope: "all",
        alreadyImported: true,
      }),
    ).toBeUndefined();
  });

  it("has nothing to import without legacy values", () => {
    expect(
      planHomePreferencesImport({
        server: { saved: false },
        legacyView: null,
        legacyScope: null,
        alreadyImported: false,
      }),
    ).toBeUndefined();
  });
});
