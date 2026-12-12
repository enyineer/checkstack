import { describe, expect, it } from "bun:test";
import {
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
      saved: false,
    });
  });

  it("returns the saved scope", () => {
    expect(resolveStoredHomePreferences({ scope: "teams" })).toEqual({
      scope: "teams",
      saved: true,
    });
  });

  it("treats a malformed stored value as not chosen", () => {
    expect(resolveStoredHomePreferences({ scope: "everything" })).toEqual({
      scope: null,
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

  it("no longer carries a Home view (Home stacks its sections)", () => {
    expect(Object.keys(GetHomePreferencesOutputSchema.shape).toSorted()).toEqual([
      "saved",
      "scope",
    ]);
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
