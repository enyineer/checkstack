import { describe, expect, it } from "bun:test";
import { compareVersions, isNewer, parseVersion } from "./version";

describe("parseVersion", () => {
  it("parses a bare and a v-prefixed version", () => {
    expect(parseVersion("1.2.3")).toEqual({
      major: 1,
      minor: 2,
      patch: 3,
      prerelease: [],
    });
    expect(parseVersion("v1.2.3")).toEqual({
      major: 1,
      minor: 2,
      patch: 3,
      prerelease: [],
    });
  });

  it("parses prerelease identifiers, numbers as numbers", () => {
    expect(parseVersion("v1.0.0-rc.7")?.prerelease).toEqual(["rc", 7]);
    expect(parseVersion("1.0.0-rc.10")?.prerelease).toEqual(["rc", 10]);
  });

  it("ignores build metadata", () => {
    expect(parseVersion("1.0.0+build.5")?.prerelease).toEqual([]);
    expect(parseVersion("1.0.0-rc.1+exp.sha.5114f85")?.prerelease).toEqual([
      "rc",
      1,
    ]);
  });

  it("returns null for anything that is not a version", () => {
    for (const input of ["", "v1", "1.2", "release-1", "1.2.3.4", "latest"]) {
      expect(parseVersion(input)).toBeNull();
    }
  });
});

describe("compareVersions", () => {
  it("orders the numeric core", () => {
    expect(compareVersions("1.0.0", "1.0.1")).toBe(-1);
    expect(compareVersions("1.2.0", "1.1.9")).toBe(1);
    expect(compareVersions("2.0.0", "1.9.9")).toBe(1);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
  });

  it("treats a v prefix as equal to the bare version", () => {
    expect(compareVersions("v1.2.3", "1.2.3")).toBe(0);
  });

  it("orders prerelease identifiers per semver", () => {
    // The canonical case from the task: rc.7 < rc.10 < the release.
    expect(compareVersions("1.0.0-rc.7", "1.0.0-rc.10")).toBe(-1);
    expect(compareVersions("1.0.0-rc.10", "1.0.0")).toBe(-1);
    expect(compareVersions("1.0.0", "1.0.0-rc.10")).toBe(1);
  });

  it("ranks numeric identifiers below alphanumeric ones", () => {
    expect(compareVersions("1.0.0-1", "1.0.0-alpha")).toBe(-1);
    expect(compareVersions("1.0.0-alpha", "1.0.0-1")).toBe(1);
  });

  it("ranks a shorter prerelease below a longer one with the same prefix", () => {
    expect(compareVersions("1.0.0-rc", "1.0.0-rc.1")).toBe(-1);
    expect(compareVersions("1.0.0-rc.1", "1.0.0-rc")).toBe(1);
  });

  it("compares a prerelease core numerically", () => {
    expect(compareVersions("1.0.0-rc.2", "1.0.0-rc.10")).toBe(-1);
    expect(compareVersions("0.9.0", "1.0.0-rc.1")).toBe(-1);
  });

  it("returns null when either side is unparsable", () => {
    expect(compareVersions("1.0.0", "latest")).toBeNull();
    expect(compareVersions("nope", "1.0.0")).toBeNull();
  });
});

describe("isNewer", () => {
  it("is true only for a strictly newer candidate", () => {
    expect(isNewer({ candidate: "1.0.1", running: "1.0.0" })).toBe(true);
    expect(isNewer({ candidate: "1.0.0", running: "1.0.0" })).toBe(false);
    expect(isNewer({ candidate: "1.0.0-rc.1", running: "1.0.0" })).toBe(false);
  });

  it("is never true for an unparsable version (no false 'update available')", () => {
    expect(isNewer({ candidate: "latest", running: "1.0.0" })).toBe(false);
    expect(isNewer({ candidate: "1.0.1", running: "nightly" })).toBe(false);
  });
});
