import { describe, expect, it } from "bun:test";
import {
  DEFAULT_UI_PREFERENCES,
  resolveStoredUiPreferences,
  UiPreferencesUpdateSchema,
} from "./ui-preferences";

describe("resolveStoredUiPreferences", () => {
  it("returns the defaults with saved=false when nothing is stored", () => {
    expect(
      resolveStoredUiPreferences({ density: null, reduceMotion: null }),
    ).toEqual({ ...DEFAULT_UI_PREFERENCES, saved: false });
    expect(
      resolveStoredUiPreferences({
        density: undefined,
        reduceMotion: undefined,
      }),
    ).toEqual({ ...DEFAULT_UI_PREFERENCES, saved: false });
  });

  it("returns stored values with saved=true", () => {
    expect(
      resolveStoredUiPreferences({ density: "compact", reduceMotion: true }),
    ).toEqual({
      density: "compact",
      reduceMotion: true,
      timeZone: "local",
      saved: true,
    });
  });

  it("fills a column that was never written with its default", () => {
    expect(
      resolveStoredUiPreferences({ density: null, reduceMotion: true }),
    ).toEqual({
      density: "comfortable",
      reduceMotion: true,
      timeZone: "local",
      saved: true,
    });
    expect(
      resolveStoredUiPreferences({ density: "compact", reduceMotion: null }),
    ).toEqual({
      density: "compact",
      reduceMotion: false,
      timeZone: "local",
      saved: true,
    });
  });

  it("falls back to the default for a malformed stored density", () => {
    expect(
      resolveStoredUiPreferences({ density: "huge", reduceMotion: false })
        .density,
    ).toBe("comfortable");
  });
});

describe("time zone preference", () => {
  it("is stored, defaults to local and falls back when malformed", () => {
    expect(
      resolveStoredUiPreferences({
        density: null,
        reduceMotion: null,
        timeZone: "Europe/Berlin",
      }),
    ).toMatchObject({ timeZone: "Europe/Berlin", saved: true });
    expect(
      resolveStoredUiPreferences({
        density: null,
        reduceMotion: null,
        timeZone: "Mars/Olympus",
      }).timeZone,
    ).toBe("local");
    expect(
      resolveStoredUiPreferences({ density: null, reduceMotion: null }).timeZone,
    ).toBe("local");
  });

  it("accepts local, utc and IANA zones in an update, rejects others", () => {
    for (const timeZone of ["local", "utc", "Asia/Tokyo"]) {
      expect(UiPreferencesUpdateSchema.safeParse({ timeZone }).success).toBe(true);
    }
    expect(UiPreferencesUpdateSchema.safeParse({ timeZone: "Nowhere/Land" }).success)
      .toBe(false);
  });
});

describe("UiPreferencesUpdateSchema", () => {
  it("accepts a partial update", () => {
    expect(UiPreferencesUpdateSchema.safeParse({ density: "compact" }).success)
      .toBe(true);
    expect(UiPreferencesUpdateSchema.safeParse({ reduceMotion: true }).success)
      .toBe(true);
  });

  it("rejects an empty update", () => {
    expect(UiPreferencesUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("rejects unknown density values and non-boolean reduceMotion", () => {
    expect(UiPreferencesUpdateSchema.safeParse({ density: "dense" }).success)
      .toBe(false);
    expect(
      UiPreferencesUpdateSchema.safeParse({ reduceMotion: "yes" }).success,
    ).toBe(false);
  });
});
