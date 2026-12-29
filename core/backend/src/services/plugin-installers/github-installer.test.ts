import { afterEach, describe, expect, it } from "bun:test";
import { GithubPluginInstaller } from "./github-installer";
import { resolveGithubToken } from "./github-token";
import { packFeedsPlugin } from "../../integration/plugin-lifecycle.fixture";

const PUBLIC_RELEASE = "https://api.github.com/repos/o/r/releases/tags/v1";
const GHE_RELEASE = "https://github.example.com/api/v3/repos/o/r/releases/tags/v1";

describe("resolveGithubToken", () => {
  it("sends the default token to public GitHub", () => {
    expect(
      resolveGithubToken({
        tokenEnvVar: undefined,
        apiUrl: PUBLIC_RELEASE,
        env: { GITHUB_TOKEN: "t" },
      }),
    ).toEqual({ tokenEnvVar: "GITHUB_TOKEN", token: "t" });
  });

  it("goes on without the default token on another host, and says why", () => {
    const { token, withheld } = resolveGithubToken({
      tokenEnvVar: undefined,
      apiUrl: GHE_RELEASE,
      env: { GITHUB_TOKEN: "t" },
    });
    expect(token).toBeUndefined();
    expect(withheld).toContain("GITHUB_TOKEN_HOST=github.example.com");
  });

  it("refuses a token named in the source for a host the operator did not set", () => {
    for (const apiUrl of [
      GHE_RELEASE,
      "http://api.github.com/repos/o/r",
      "https://api.github.com@github.example.com/repos/o/r",
      "https://api.github.com:8443/repos/o/r",
    ]) {
      expect(() =>
        resolveGithubToken({
          tokenEnvVar: "GITHUB_TOKEN_GHE",
          apiUrl,
          env: { GITHUB_TOKEN_GHE: "t" },
        }),
      ).toThrow("GITHUB_TOKEN_GHE_HOST");
    }
  });

  it("sends a token to the host the operator set, and nowhere else", () => {
    for (const host of [
      "github.example.com",
      "https://github.example.com/api/v3",
    ]) {
      const env = { GITHUB_TOKEN_GHE: "t", GITHUB_TOKEN_GHE_HOST: host };
      expect(
        resolveGithubToken({
          tokenEnvVar: "GITHUB_TOKEN_GHE",
          apiUrl: GHE_RELEASE,
          env,
        }).token,
      ).toBe("t");
      expect(() =>
        resolveGithubToken({
          tokenEnvVar: "GITHUB_TOKEN_GHE",
          apiUrl: PUBLIC_RELEASE,
          env,
        }),
      ).toThrow("only sent to https://github.example.com");
    }
  });

  it("does not take the host variable for a token", () => {
    expect(() =>
      resolveGithubToken({
        tokenEnvVar: "GITHUB_TOKEN_HOST",
        apiUrl: PUBLIC_RELEASE,
        env: { GITHUB_TOKEN_HOST: "github.example.com" },
      }),
    ).toThrow("not a token");
  });
});

describe("GithubPluginInstaller", () => {
  const cleanups: Array<() => void | Promise<void>> = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();
  });

  const setEnv = (name: string, value: string) => {
    const before = process.env[name];
    process.env[name] = value;
    cleanups.push(() => {
      if (before === undefined) delete process.env[name];
      else process.env[name] = before;
    });
  };

  interface Seen {
    server: "api" | "storage";
    path: string;
    authorization: string | null;
    accept: string | null;
  }

  /**
   * GitHub with a private repository: the asset in the API needs the token and
   * redirects to the storage host, the browser address answers 404.
   */
  async function privateRepository({ assetOnOtherHost = false } = {}) {
    const seen: Seen[] = [];
    const tarball = await packFeedsPlugin({ version: "1.0.0" });
    const note = (server: Seen["server"], request: Request) => {
      const path = new URL(request.url).pathname;
      seen.push({
        server,
        path,
        authorization: request.headers.get("authorization"),
        accept: request.headers.get("accept"),
      });
      return path;
    };
    const storage = Bun.serve({
      port: 0,
      fetch: (request) => {
        note("storage", request);
        return new Response(tarball);
      },
    });
    const api: Bun.Server<undefined> = Bun.serve({
      port: 0,
      fetch: (request): Response => {
        const path = note("api", request);
        const signedIn = request.headers.get("authorization") === "Bearer t0ken";
        if (path.endsWith("/releases/tags/v1")) {
          return Response.json({
            tag_name: "v1",
            assets: [
              {
                name: "feeds.tgz",
                size: tarball.byteLength,
                url: assetOnOtherHost
                  ? `${storage.url.origin}/assets/1`
                  : `${api.url.origin}/assets/1`,
                browser_download_url: `${storage.url.origin}/browser/feeds.tgz`,
              },
            ],
          });
        }
        return signedIn && request.headers.get("accept") === "application/octet-stream"
          ? Response.redirect(`${storage.url.origin}/signed/1`, 302)
          : new Response(null, { status: 404 });
      },
    });
    cleanups.push(
      () => api.stop(true),
      () => storage.stop(true),
    );
    return { api, seen };
  }

  const fetchFrom = ({ origin, tokenEnvVar }: { origin: string; tokenEnvVar?: string }) =>
    new GithubPluginInstaller("/unused").fetchTarball({
      type: "github",
      owner: "o",
      repo: "r",
      tag: "v1",
      apiBaseUrl: origin,
      tokenEnvVar,
    });

  it("downloads from a private repository through the API, without passing the token on", async () => {
    const { api, seen } = await privateRepository();
    setEnv("GITHUB_TOKEN_TEST", "t0ken");
    setEnv("GITHUB_TOKEN_TEST_HOST", api.url.origin);

    const { packageJson } = await fetchFrom({
      origin: api.url.origin,
      tokenEnvVar: "GITHUB_TOKEN_TEST",
    });

    expect(packageJson.name).toBe("@acme/feeds-backend");
    expect(seen).toEqual([
      {
        server: "api",
        path: "/repos/o/r/releases/tags/v1",
        authorization: "Bearer t0ken",
        accept: "application/vnd.github+json",
      },
      {
        server: "api",
        path: "/assets/1",
        authorization: "Bearer t0ken",
        accept: "application/octet-stream",
      },
      {
        server: "storage",
        path: "/signed/1",
        authorization: null,
        accept: "application/octet-stream",
      },
    ]);
  });

  it("sends no token to an asset on another host", async () => {
    const { api, seen } = await privateRepository({ assetOnOtherHost: true });
    setEnv("GITHUB_TOKEN_TEST", "t0ken");
    setEnv("GITHUB_TOKEN_TEST_HOST", api.url.origin);

    await fetchFrom({ origin: api.url.origin, tokenEnvVar: "GITHUB_TOKEN_TEST" });

    expect(
      seen.map(({ server, path, authorization }) => ({ server, path, authorization })),
    ).toEqual([
      {
        server: "api",
        path: "/repos/o/r/releases/tags/v1",
        authorization: "Bearer t0ken",
      },
      { server: "storage", path: "/browser/feeds.tgz", authorization: null },
    ]);
  });

  it("keeps the default token from a host the operator did not set", async () => {
    const { api, seen } = await privateRepository();
    setEnv("GITHUB_TOKEN", "t0ken");

    await fetchFrom({ origin: api.url.origin });

    expect(seen.map(({ authorization }) => authorization)).toEqual([null, null]);
  });

  it("reads no other variable of the server, and asks nobody", async () => {
    const { api, seen } = await privateRepository();
    setEnv("CHECKSTACK_TEST_MASTER_KEY", "s3cret");

    await expect(
      fetchFrom({ origin: api.url.origin, tokenEnvVar: "CHECKSTACK_TEST_MASTER_KEY" }),
    ).rejects.toThrow("Use GITHUB_TOKEN or a name that starts with GITHUB_TOKEN_.");
    expect(seen).toEqual([]);
  });
});
