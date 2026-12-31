import { beforeEach, describe, expect, it } from "bun:test";
import {
  consumeNavigationSource,
  markNavigationSource,
  NAVIGATION_SOURCE_MAX_AGE_MS,
} from "./navigation-source";

describe("navigation source", () => {
  beforeEach(() => {
    consumeNavigationSource({ at: Date.now() + 1_000_000 });
  });

  it("returns the marked source once, then nothing", () => {
    markNavigationSource({ source: "sidebar", at: 1000 });
    expect(consumeNavigationSource({ at: 1100 })).toBe("sidebar");
    expect(consumeNavigationSource({ at: 1200 })).toBeUndefined();
  });

  it("the last mark wins (a specific surface overrides the generic link)", () => {
    markNavigationSource({ source: "link", at: 1000 });
    markNavigationSource({ source: "breadcrumb", at: 1000 });
    expect(consumeNavigationSource({ at: 1001 })).toBe("breadcrumb");
  });

  it("ignores a stale mark from a click that never navigated", () => {
    markNavigationSource({ source: "commandPalette", at: 1000 });
    expect(
      consumeNavigationSource({ at: 1000 + NAVIGATION_SOURCE_MAX_AGE_MS + 1 }),
    ).toBeUndefined();
  });

  it("returns undefined when nothing was marked", () => {
    expect(consumeNavigationSource({ at: 5 })).toBeUndefined();
  });
});
