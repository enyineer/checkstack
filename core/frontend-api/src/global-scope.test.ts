import { describe, expect, it } from "bun:test";
import {
  ALL_ENVIRONMENTS,
  applyStickyScope,
  effectiveEnvironmentId,
  isScopePaused,
  readScopeParams,
  writeScopeParams,
} from "./global-scope";
import { isKioskActive } from "./kiosk";
import { readNavigationOrigin } from "./page-context";

describe("readScopeParams / writeScopeParams", () => {
  it("round-trips env, range and refresh", () => {
    const written = writeScopeParams({
      params: new URLSearchParams("tab=x"),
      patch: {
        environment: "env-1",
        timeRange: { from: "now-6h", to: "now" },
        refreshSeconds: 60,
      },
    });
    expect(written.get("tab")).toBe("x");
    expect(readScopeParams({ params: written })).toEqual({
      environment: "env-1",
      timeRange: { from: "now-6h", to: "now" },
      refreshSeconds: 60,
    });
  });

  it("ignores invalid from/to and refresh", () => {
    const state = readScopeParams({
      params: new URLSearchParams("from=yesterday&to=now&refresh=-5"),
    });
    expect(state).toEqual({});
  });

  it("needs both ends of the range", () => {
    expect(
      readScopeParams({ params: new URLSearchParams("from=now-1h") }),
    ).toEqual({});
  });

  it("null removes params", () => {
    const next = writeScopeParams({
      params: new URLSearchParams("env=a&from=now-1h&to=now&refresh=10"),
      patch: { environment: null, timeRange: null, refreshSeconds: null },
    });
    expect(next.toString()).toBe("");
  });

  it("keeps dashboard-style links valid", () => {
    expect(
      readScopeParams({
        params: new URLSearchParams("from=now-6h&to=now&refresh=30"),
      }),
    ).toEqual({ timeRange: { from: "now-6h", to: "now" }, refreshSeconds: 30 });
  });
});

describe("applyStickyScope", () => {
  const sticky = {
    environment: "env-1",
    timeRange: { from: "now-1h", to: "now" },
    refreshSeconds: 10,
  };

  it("carries chosen values onto a route that uses them", () => {
    const next = applyStickyScope({
      params: new URLSearchParams(),
      sticky,
      scope: { environment: true, time: true },
    });
    expect(next && readScopeParams({ params: next })).toEqual(sticky);
  });

  it("only applies controls the route uses", () => {
    const next = applyStickyScope({
      params: new URLSearchParams(),
      sticky,
      scope: { environment: true, time: false },
    });
    expect(next?.toString()).toBe("env=env-1");
  });

  it("never overrides values already in the URL", () => {
    expect(
      applyStickyScope({
        params: new URLSearchParams("env=b&from=now-2d&to=now&refresh=0"),
        sticky,
        scope: { environment: true, time: true },
      }),
    ).toBeUndefined();
  });

  it("does nothing without sticky values", () => {
    expect(
      applyStickyScope({
        params: new URLSearchParams(),
        sticky: {},
        scope: { environment: true, time: true },
      }),
    ).toBeUndefined();
  });
});

describe("effectiveEnvironmentId", () => {
  it("prefers the URL, then the default", () => {
    expect(
      effectiveEnvironmentId({ urlEnvironment: "a", defaultEnvironmentId: "b" }),
    ).toBe("a");
    expect(
      effectiveEnvironmentId({
        urlEnvironment: undefined,
        defaultEnvironmentId: "b",
      }),
    ).toBe("b");
  });

  it("an explicit all overrides the default", () => {
    expect(
      effectiveEnvironmentId({
        urlEnvironment: ALL_ENVIRONMENTS,
        defaultEnvironmentId: "b",
      }),
    ).toBeUndefined();
  });
});

describe("isScopePaused", () => {
  it("is paused for an explicit pause or an absolute range", () => {
    const relative = { from: "now-1h", to: "now" };
    const absolute = {
      from: "2026-01-01T00:00:00Z",
      to: "2026-01-02T00:00:00Z",
    };
    expect(isScopePaused({ explicitPause: false, timeRange: relative })).toBe(
      false,
    );
    expect(isScopePaused({ explicitPause: true, timeRange: relative })).toBe(
      true,
    );
    expect(isScopePaused({ explicitPause: false, timeRange: absolute })).toBe(
      true,
    );
  });
});

describe("isKioskActive", () => {
  it("is on only for kiosk routes with the param", () => {
    const params = new URLSearchParams("kiosk");
    expect(isKioskActive({ routeSupportsKiosk: true, params })).toBe(true);
    expect(isKioskActive({ routeSupportsKiosk: false, params })).toBe(false);
    expect(
      isKioskActive({
        routeSupportsKiosk: true,
        params: new URLSearchParams(),
      }),
    ).toBe(false);
  });
});

describe("readNavigationOrigin", () => {
  it("accepts an in-app origin only", () => {
    expect(
      readNavigationOrigin({ origin: { label: "checkout", href: "/systems/1" } }),
    ).toEqual({ label: "checkout", href: "/systems/1" });
    expect(
      readNavigationOrigin({
        origin: { label: "x", href: "https://evil.example" },
      }),
    ).toBeUndefined();
    expect(
      readNavigationOrigin({ origin: { label: "x", href: "//evil.example" } }),
    ).toBeUndefined();
    expect(readNavigationOrigin(null)).toBeUndefined();
    expect(readNavigationOrigin({ origin: "x" })).toBeUndefined();
  });
});
