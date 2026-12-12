import { describe, expect, it } from "bun:test";
import { GITHUB_ACCEPT, fetchReleases, performCheck } from "./check";

const NOW = new Date("2026-02-01T12:00:00.000Z");

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function release(tag: string, prerelease = false) {
  return {
    tag_name: tag,
    name: tag,
    html_url: `https://github.com/enyineer/checkstack/releases/tag/${tag}`,
    prerelease,
    draft: false,
    published_at: "2026-01-01T00:00:00Z",
  };
}

describe("fetchReleases", () => {
  it("sends the GitHub Accept header, a User-Agent and a timeout signal", async () => {
    let seenInit: RequestInit | undefined;
    await fetchReleases({
      version: "1.0.0",
      url: "https://api.github.com/repos/enyineer/checkstack/releases",
      fetch: async (_input, init) => {
        seenInit = init;
        return jsonResponse([]);
      },
    });
    const headers = new Headers(seenInit?.headers);
    expect(headers.get("accept")).toBe(GITHUB_ACCEPT);
    expect(headers.get("user-agent")).toBe("checkstack-update-check/1.0.0");
    expect(seenInit?.signal).toBeInstanceOf(AbortSignal);
  });

  it("throws on a non-ok response", async () => {
    await expect(
      fetchReleases({
        version: "1.0.0",
        url: "https://api.github.com/x",
        fetch: async () => jsonResponse({}, 503),
      }),
    ).rejects.toThrow("http-503");
  });
});

describe("performCheck", () => {
  it("reports an available update", async () => {
    const result = await performCheck({
      url: "https://api.github.com/x",
      releaseLine: "stable",
      runningVersion: "1.0.0",
      now: () => NOW,
      fetch: async () => jsonResponse([release("v1.0.1")]),
    });
    expect(result).toEqual({
      checkedAt: NOW.toISOString(),
      outcome: "ok",
      latestVersion: "v1.0.1",
      updateAvailable: true,
      url: "https://github.com/enyineer/checkstack/releases/tag/v1.0.1",
      reason: null,
    });
  });

  it("reports up to date when the running version is newest", async () => {
    const result = await performCheck({
      url: "https://api.github.com/x",
      releaseLine: "stable",
      runningVersion: "1.0.1",
      now: () => NOW,
      fetch: async () => jsonResponse([release("v1.0.1")]),
    });
    expect(result.updateAvailable).toBe(false);
    expect(result.latestVersion).toBe("v1.0.1");
  });

  it("honours the rc line", async () => {
    const result = await performCheck({
      url: "https://api.github.com/x",
      releaseLine: "rc",
      runningVersion: "1.0.0",
      now: () => NOW,
      fetch: async () => jsonResponse([release("v1.1.0-rc.1", true)]),
    });
    expect(result.updateAvailable).toBe(true);
    expect(result.latestVersion).toBe("v1.1.0-rc.1");
  });

  it("records an http error without throwing", async () => {
    const result = await performCheck({
      url: "https://api.github.com/x",
      releaseLine: "stable",
      runningVersion: "1.0.0",
      now: () => NOW,
      fetch: async () => jsonResponse({}, 500),
    });
    expect(result.outcome).toBe("error");
    expect(result.reason).toBe("http-500");
    expect(result.updateAvailable).toBe(false);
  });

  it("records a network error", async () => {
    const result = await performCheck({
      url: "https://api.github.com/x",
      releaseLine: "stable",
      runningVersion: "1.0.0",
      now: () => NOW,
      fetch: async () => {
        throw new Error("boom");
      },
    });
    expect(result.outcome).toBe("error");
    expect(result.reason).toBe("network-error");
  });

  it("records an invalid response shape", async () => {
    const result = await performCheck({
      url: "https://api.github.com/x",
      releaseLine: "stable",
      runningVersion: "1.0.0",
      now: () => NOW,
      fetch: async () => jsonResponse({ not: "an array" }),
    });
    expect(result.outcome).toBe("error");
    expect(result.reason).toBe("invalid-response");
  });

  it("records a timeout", async () => {
    const result = await performCheck({
      url: "https://api.github.com/x",
      releaseLine: "stable",
      runningVersion: "1.0.0",
      now: () => NOW,
      fetch: async () => {
        const error = new Error("timed out");
        error.name = "TimeoutError";
        throw error;
      },
    });
    expect(result.reason).toBe("timeout");
  });

  it("reports unknown (never available) for an unparsable running version", async () => {
    const result = await performCheck({
      url: "https://api.github.com/x",
      releaseLine: "stable",
      runningVersion: "nightly",
      now: () => NOW,
      fetch: async () => jsonResponse([release("v1.0.1")]),
    });
    expect(result.outcome).toBe("error");
    expect(result.reason).toBe("unparsable-version");
    expect(result.updateAvailable).toBe(false);
  });
});
