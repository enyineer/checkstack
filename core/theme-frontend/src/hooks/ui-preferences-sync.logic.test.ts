import { describe, expect, it } from "bun:test";
import {
  parseCachedUiPreferences,
  planUiPreferencesSync,
} from "./ui-preferences-sync.logic";

const defaults = {
  density: "comfortable" as const,
  reduceMotion: false,
  timeZone: "local",
  saved: false,
};

describe("parseCachedUiPreferences", () => {
  it("parses explicit cached values", () => {
    expect(
      parseCachedUiPreferences({ density: "compact", reduceMotion: "true" }),
    ).toEqual({ density: "compact", reduceMotion: true });
    expect(
      parseCachedUiPreferences({ density: "comfortable", reduceMotion: "false" }),
    ).toEqual({ density: "comfortable", reduceMotion: false });
  });

  it("treats absent or malformed values as not cached", () => {
    expect(
      parseCachedUiPreferences({ density: null, reduceMotion: null }),
    ).toEqual({ density: undefined, reduceMotion: undefined });
    expect(
      parseCachedUiPreferences({ density: "huge", reduceMotion: "1" }),
    ).toEqual({ density: undefined, reduceMotion: undefined });
  });
});

describe("planUiPreferencesSync: time zone", () => {
  it("always applies the server's time zone and never imports one", () => {
    const plan = planUiPreferencesSync({
      server: { ...defaults, timeZone: "Europe/Berlin", saved: true },
      cached: {},
      alreadyImported: false,
    });
    expect(plan.apply.timeZone).toBe("Europe/Berlin");
    expect(plan.importToServer).toBeUndefined();
  });
});

describe("planUiPreferencesSync", () => {
  it("applies saved server preferences and ignores the cache", () => {
    const plan = planUiPreferencesSync({
      server: { density: "compact", reduceMotion: false, timeZone: "local", saved: true },
      cached: { density: "comfortable", reduceMotion: true },
      alreadyImported: false,
    });
    expect(plan).toEqual({
      apply: { density: "compact", reduceMotion: false, timeZone: "local" },
    });
  });

  it("imports cached values once when the server has none", () => {
    const plan = planUiPreferencesSync({
      server: defaults,
      cached: { density: "compact", reduceMotion: true },
      alreadyImported: false,
    });
    expect(plan).toEqual({
      apply: { density: "compact", reduceMotion: true, timeZone: "local" },
      importToServer: { density: "compact", reduceMotion: true },
    });
  });

  it("imports only the cached values that differ from the defaults", () => {
    const plan = planUiPreferencesSync({
      server: defaults,
      cached: { density: "comfortable", reduceMotion: true },
      alreadyImported: false,
    });
    expect(plan).toEqual({
      apply: { density: "comfortable", reduceMotion: true, timeZone: "local" },
      importToServer: { reduceMotion: true },
    });
  });

  it("imports nothing when the cache holds only defaults or nothing", () => {
    expect(
      planUiPreferencesSync({
        server: defaults,
        cached: { density: "comfortable", reduceMotion: false },
        alreadyImported: false,
      }),
    ).toEqual({ apply: { density: "comfortable", reduceMotion: false, timeZone: "local" } });
    expect(
      planUiPreferencesSync({
        server: defaults,
        cached: {},
        alreadyImported: false,
      }),
    ).toEqual({ apply: { density: "comfortable", reduceMotion: false, timeZone: "local" } });
  });

  it("never imports twice from the same browser", () => {
    const plan = planUiPreferencesSync({
      server: defaults,
      cached: { density: "compact", reduceMotion: true },
      alreadyImported: true,
    });
    expect(plan).toEqual({
      apply: { density: "comfortable", reduceMotion: false, timeZone: "local" },
    });
  });
});
