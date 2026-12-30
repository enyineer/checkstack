import { describe, expect, it } from "bun:test";
import {
  evaluateUpdateCheck,
  selectNewestRelease,
  type GithubRelease,
} from "./release";

function release(
  overrides: Partial<GithubRelease> & { tag_name: string },
): GithubRelease {
  return {
    html_url: `https://github.com/enyineer/checkstack/releases/tag/${overrides.tag_name}`,
    prerelease: false,
    draft: false,
    name: overrides.tag_name,
    published_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("selectNewestRelease", () => {
  it("picks the newest stable release on the stable line", () => {
    const newest = selectNewestRelease({
      releaseLine: "stable",
      releases: [
        release({ tag_name: "v1.0.0" }),
        release({ tag_name: "v1.0.2" }),
        release({ tag_name: "v1.0.1" }),
      ],
    });
    expect(newest?.tag).toBe("v1.0.2");
  });

  it("ignores prereleases on the stable line", () => {
    const newest = selectNewestRelease({
      releaseLine: "stable",
      releases: [
        release({ tag_name: "v1.0.0" }),
        release({ tag_name: "v1.1.0-rc.1", prerelease: true }),
      ],
    });
    expect(newest?.tag).toBe("v1.0.0");
  });

  it("considers prereleases on the rc line", () => {
    const newest = selectNewestRelease({
      releaseLine: "rc",
      releases: [
        release({ tag_name: "v1.0.0" }),
        release({ tag_name: "v1.1.0-rc.2", prerelease: true }),
      ],
    });
    expect(newest?.tag).toBe("v1.1.0-rc.2");
  });

  it("orders rc identifiers correctly (rc.10 > rc.7)", () => {
    const newest = selectNewestRelease({
      releaseLine: "rc",
      releases: [
        release({ tag_name: "v1.0.0-rc.7", prerelease: true }),
        release({ tag_name: "v1.0.0-rc.10", prerelease: true }),
      ],
    });
    expect(newest?.tag).toBe("v1.0.0-rc.10");
  });

  it("ignores drafts", () => {
    const newest = selectNewestRelease({
      releaseLine: "rc",
      releases: [
        release({ tag_name: "v1.0.0" }),
        release({ tag_name: "v2.0.0", draft: true }),
      ],
    });
    expect(newest?.tag).toBe("v1.0.0");
  });

  it("skips a release whose tag cannot be parsed", () => {
    const newest = selectNewestRelease({
      releaseLine: "stable",
      releases: [
        release({ tag_name: "v1.0.0" }),
        release({ tag_name: "latest" }),
      ],
    });
    expect(newest?.tag).toBe("v1.0.0");
  });

  it("returns null when nothing is on the line", () => {
    expect(
      selectNewestRelease({
        releaseLine: "stable",
        releases: [release({ tag_name: "v1.0.0-rc.1", prerelease: true })],
      }),
    ).toBeNull();
    expect(
      selectNewestRelease({ releaseLine: "stable", releases: [] }),
    ).toBeNull();
  });
});

describe("evaluateUpdateCheck", () => {
  it("reports an update when a newer release is on the line", () => {
    const result = evaluateUpdateCheck({
      runningVersion: "1.0.0",
      releaseLine: "stable",
      releases: [release({ tag_name: "v1.0.1" })],
    });
    expect(result).toEqual({
      outcome: "ok",
      latestVersion: "v1.0.1",
      updateAvailable: true,
      url: "https://github.com/enyineer/checkstack/releases/tag/v1.0.1",
      reason: null,
    });
  });

  it("reports up to date when the running version is the newest", () => {
    const result = evaluateUpdateCheck({
      runningVersion: "1.0.1",
      releaseLine: "stable",
      releases: [release({ tag_name: "v1.0.1" })],
    });
    expect(result.updateAvailable).toBe(false);
    expect(result.latestVersion).toBe("v1.0.1");
  });

  it("does not treat an rc as available on the stable line", () => {
    const result = evaluateUpdateCheck({
      runningVersion: "1.0.0",
      releaseLine: "stable",
      releases: [release({ tag_name: "v1.1.0-rc.1", prerelease: true })],
    });
    expect(result.updateAvailable).toBe(false);
    expect(result.latestVersion).toBeNull();
  });

  it("treats an rc as available on the rc line", () => {
    const result = evaluateUpdateCheck({
      runningVersion: "1.0.0",
      releaseLine: "rc",
      releases: [release({ tag_name: "v1.1.0-rc.1", prerelease: true })],
    });
    expect(result.updateAvailable).toBe(true);
    expect(result.latestVersion).toBe("v1.1.0-rc.1");
  });

  it("returns unknown (never available) for an unparsable running version", () => {
    const result = evaluateUpdateCheck({
      runningVersion: "nightly",
      releaseLine: "stable",
      releases: [release({ tag_name: "v1.0.1" })],
    });
    expect(result.outcome).toBe("error");
    expect(result.reason).toBe("unparsable-version");
    expect(result.updateAvailable).toBe(false);
  });

  it("reports unknown, not up to date, when there is no release", () => {
    const result = evaluateUpdateCheck({
      runningVersion: "1.0.0",
      releaseLine: "stable",
      releases: [],
    });
    expect(result).toEqual({
      outcome: "error",
      latestVersion: null,
      updateAvailable: false,
      url: null,
      reason: "no-release-found",
    });
  });
});
