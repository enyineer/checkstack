import { afterEach, describe, expect, test } from "bun:test";
import {
  declareTopLevelMount,
  matchTopLevelHandler,
  redactTopLevelPath,
  resetTopLevelMounts,
  topLevelBodyLimit,
} from "./top-level-handlers";

const handler = (label: string) => async () => new Response(label);

afterEach(() => resetTopLevelMounts());

describe("declareTopLevelMount", () => {
  test("rejects an invalid segment", () => {
    for (const segment of ["", "Push", "a/b", "../x", "1push", "x".repeat(40)]) {
      expect(() =>
        declareTopLevelMount({
          owner: "test",
          segment,
          handler: handler("x"),
          secretPathSegments: 0,
        }),
      ).toThrow();
    }
  });

  test("rejects a segment that is already taken", () => {
    declareTopLevelMount({ owner: "test", segment: "push", handler: handler("a"), secretPathSegments: 1 });
    expect(() =>
      declareTopLevelMount({ owner: "test", segment: "push", handler: handler("b"), secretPathSegments: 1 }),
    ).toThrow();
  });
});

describe("matchTopLevelHandler", () => {
  test("serves the mount and every sub-path", async () => {
    declareTopLevelMount({ owner: "test", segment: "push", handler: handler("push"), secretPathSegments: 1 });
    for (const pathname of ["/api/push", "/api/push/abc", "/api/push/abc/start"]) {
      const match = matchTopLevelHandler({ pathname, isPluginId: () => false });
      expect(match).toBeDefined();
      expect(await (await match!(new Request("http://x"))).text()).toBe("push");
    }
  });

  test("never shadows a real plugin id", () => {
    declareTopLevelMount({ owner: "test", segment: "push", handler: handler("push"), secretPathSegments: 1 });
    expect(
      matchTopLevelHandler({
        pathname: "/api/push/abc",
        isPluginId: (id) => id === "push",
      }),
    ).toBeUndefined();
  });

  test("does not prefix-match a plugin whose id merely starts with the segment", () => {
    declareTopLevelMount({ owner: "test", segment: "push", handler: handler("push"), secretPathSegments: 1 });
    expect(
      matchTopLevelHandler({ pathname: "/api/pushover/abc", isPluginId: () => true }),
    ).toBeUndefined();
    expect(
      matchTopLevelHandler({ pathname: "/api/pushover/abc", isPluginId: () => false }),
    ).toBeUndefined();
  });

  test("ignores non-api paths and unmounted segments", () => {
    declareTopLevelMount({ owner: "test", segment: "push", handler: handler("push"), secretPathSegments: 1 });
    expect(matchTopLevelHandler({ pathname: "/push/abc", isPluginId: () => false })).toBeUndefined();
    expect(matchTopLevelHandler({ pathname: "/api/catalog/x", isPluginId: () => false })).toBeUndefined();
  });
});

describe("redactTopLevelPath", () => {
  test("redacts only the declared secret segments", () => {
    declareTopLevelMount({ owner: "test", segment: "push", handler: handler("push"), secretPathSegments: 1 });
    expect(redactTopLevelPath({ pathname: "/api/push/abc123" })).toBe("/api/push/[redacted]");
    expect(redactTopLevelPath({ pathname: "/api/push/abc123/start" })).toBe(
      "/api/push/[redacted]/start",
    );
    expect(redactTopLevelPath({ pathname: "/api/push" })).toBe("/api/push");
  });

  test("leaves every other path untouched", () => {
    declareTopLevelMount({ owner: "test", segment: "push", handler: handler("push"), secretPathSegments: 1 });
    expect(redactTopLevelPath({ pathname: "/api/catalog/getSystems" })).toBe("/api/catalog/getSystems");
    expect(redactTopLevelPath({ pathname: "/" })).toBe("/");
  });

  test("a mount without secret segments is not redacted", () => {
    declareTopLevelMount({ owner: "test", segment: "open", handler: handler("o"), secretPathSegments: 0 });
    expect(redactTopLevelPath({ pathname: "/api/open/abc" })).toBe("/api/open/abc");
  });
});

describe("topLevelBodyLimit", () => {
  test("a mount may declare a limit lower than the platform default", () => {
    declareTopLevelMount({
      owner: "test",
      segment: "push",
      handler: handler("push"),
      secretPathSegments: 1,
      maxBodyBytes: 64 * 1024,
    });
    expect(
      topLevelBodyLimit({ pathname: "/api/push/abc", isPluginId: () => false }),
    ).toBe(64 * 1024);
  });

  test("no limit for a mount without one, a plugin id, or another path", () => {
    declareTopLevelMount({ owner: "test", segment: "open", handler: handler("o"), secretPathSegments: 0 });
    declareTopLevelMount({
      owner: "test",
      segment: "push",
      handler: handler("p"),
      secretPathSegments: 1,
      maxBodyBytes: 100,
    });
    expect(topLevelBodyLimit({ pathname: "/api/open/x", isPluginId: () => false })).toBeUndefined();
    expect(topLevelBodyLimit({ pathname: "/api/push/x", isPluginId: () => true })).toBeUndefined();
    expect(topLevelBodyLimit({ pathname: "/api/catalog/x", isPluginId: () => false })).toBeUndefined();
  });

  test("rejects a non-positive limit", () => {
    expect(() =>
      declareTopLevelMount({
        owner: "test",
        segment: "push",
        handler: handler("p"),
        secretPathSegments: 1,
        maxBodyBytes: 0,
      }),
    ).toThrow();
  });

  test("keeps an installed plugin to segments that carry its id", () => {
    const mount = (segment: string) =>
      declareTopLevelMount({
        owner: "acme",
        firstParty: false,
        segment,
        handler: async () => new Response(),
        secretPathSegments: 0,
      });
    expect(() => mount("webhooks")).toThrow(
      `Plugin 'acme' cannot mount "/api/webhooks"`,
    );
    mount("acme-hooks");
  });
});
