import { describe, expect, it, mock, spyOn } from "bun:test";

// The module reads the host's share scope through the MF runtime; stub it so
// the pure logic and the log wiring are exercised without a federation host.
mock.module("@module-federation/runtime", () => ({
  registerRemotes: () => {},
  loadRemote: () => Promise.resolve(undefined),
  getInstance: () => ({
    shareScopeMap: { default: { react: { "19.2.7": {} } } },
  }),
}));

const {
  findSharedMismatches,
  formatSharedMismatch,
  rangeSatisfied,
  readHostSharedVersions,
  warnOnSharedVersionMismatch,
} = await import("./shared-version-check");

describe("rangeSatisfied", () => {
  it.each([
    ["^19.0.0", "19.2.7", true],
    ["^19.0.0", "18.3.1", false],
    ["^19.0.0", "20.0.0", false],
    ["^0.20.0", "0.20.4", true],
    ["^0.20.0", "0.21.0", false],
    ["^0.0.3", "0.0.4", false],
    ["~5.1.0", "5.1.9", true],
    ["~5.1.0", "5.2.0", false],
    [">=8.0.0", "8.5.1", true],
    [">=8.0.0", "7.9.0", false],
    ["5.100.14", "5.100.14", true],
    ["5.100.14", "5.100.15", false],
    ["*", "1.2.3", true],
    ["^19", "19.0.1", true],
  ])("%s vs %s", (range, version, expected) => {
    expect(rangeSatisfied({ range, version })).toBe(expected);
  });

  it("does not judge a range form it does not understand", () => {
    expect(rangeSatisfied({ range: "^18 || ^19", version: "19.0.0" })).toBe(
      undefined,
    );
    expect(rangeSatisfied({ range: "next", version: "19.0.0" })).toBe(undefined);
  });
});

describe("findSharedMismatches", () => {
  it("reports a singleton whose required range the host does not provide", () => {
    expect(
      findSharedMismatches({
        remote: [
          {
            name: "react",
            version: "18.3.1",
            requiredVersion: "^18.0.0",
            singleton: true,
          },
          { name: "react-router", requiredVersion: "^8.0.0", singleton: true },
        ],
        hostVersions: { react: ["19.2.7"], "react-router": ["8.5.1"] },
      }),
    ).toEqual([
      {
        name: "react",
        requiredVersion: "^18.0.0",
        hostVersions: ["19.2.7"],
        builtWith: "18.3.1",
      },
    ]);
  });

  it("ignores dependencies the host does not share and non-singletons", () => {
    expect(
      findSharedMismatches({
        remote: [
          { name: "lodash", requiredVersion: "^4.0.0", singleton: true },
          { name: "react", requiredVersion: "^18.0.0", singleton: false },
        ],
        hostVersions: { react: ["19.2.7"] },
      }),
    ).toEqual([]);
  });

  it("accepts a range that any provided host version satisfies", () => {
    expect(
      findSharedMismatches({
        remote: [{ name: "react", requiredVersion: "^19.0.0", singleton: true }],
        hostVersions: { react: ["18.3.1", "19.2.7"] },
      }),
    ).toEqual([]);
  });
});

describe("formatSharedMismatch", () => {
  it("names the plugin, its package and both versions", () => {
    const line = formatSharedMismatch({
      pluginId: "widget",
      packageName: "@acme/widget-frontend",
      mismatch: {
        name: "react",
        requiredVersion: "^18.0.0",
        hostVersions: ["19.2.7"],
        builtWith: "18.3.1",
      },
    });
    expect(line).toContain('Plugin "widget"');
    expect(line).toContain("@acme/widget-frontend");
    expect(line).toContain("react@^18.0.0");
    expect(line).toContain("19.2.7");
    expect(line).toContain("built against 18.3.1");
  });
});

describe("readHostSharedVersions", () => {
  it("lists the versions in the host's default share scope", () => {
    expect(readHostSharedVersions()).toEqual({ react: ["19.2.7"] });
  });
});

describe("warnOnSharedVersionMismatch", () => {
  const manifest = (requiredVersion: string) => ({
    ok: true,
    json: () =>
      Promise.resolve({
        shared: [
          {
            name: "react",
            version: "18.3.1",
            requiredVersion,
            singleton: true,
          },
        ],
      }),
  });

  it("warns once per mismatch and fetches the plugin's manifest", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = mock(() => Promise.resolve(manifest("^18.0.0")));
    const original = global.fetch;
    (global as unknown as { fetch: unknown }).fetch = fetchMock;
    try {
      await warnOnSharedVersionMismatch({
        packageName: "@acme/widget-frontend",
        pluginId: "widget",
      });
      expect(fetchMock).toHaveBeenCalledWith(
        "/assets/plugins/@acme/widget-frontend/mf-manifest.json",
      );
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain("@acme/widget-frontend");
    } finally {
      global.fetch = original;
      warn.mockRestore();
    }
  });

  it("stays silent for a compatible plugin and for a failing fetch", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const original = global.fetch;
    try {
      (global as unknown as { fetch: unknown }).fetch = mock(() =>
        Promise.resolve(manifest("^19.0.0")),
      );
      await warnOnSharedVersionMismatch({ packageName: "@acme/ok" });
      (global as unknown as { fetch: unknown }).fetch = mock(() =>
        Promise.reject(new Error("offline")),
      );
      await warnOnSharedVersionMismatch({ packageName: "@acme/offline" });
      expect(warn).not.toHaveBeenCalled();
    } finally {
      global.fetch = original;
      warn.mockRestore();
    }
  });
});
