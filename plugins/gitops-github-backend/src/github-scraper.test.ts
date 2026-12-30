import { describe, it, expect } from "bun:test";
import { githubScraper, MAX_TREE_REQUESTS_PER_REPO } from "./github-scraper";
import type { ScraperOptions, FetchFn } from "@checkstack/gitops-backend-api";
import type { Logger } from "@checkstack/common";

const mockLogger: Logger = {
  info: () => {},
  error: () => {},
  warn: () => {},
  debug: () => {},
};

/**
 * Creates a mock fetch that returns pre-configured responses based on URL patterns.
 */
function createMockFetch(
  handlers: Array<{
    pattern: string | RegExp;
    response: unknown;
    status?: number;
    headers?: Record<string, string>;
  }>,
): FetchFn {
  return async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();

    for (const handler of handlers) {
      const matches =
        typeof handler.pattern === "string"
          ? url.includes(handler.pattern)
          : handler.pattern.test(url);

      if (matches) {
        return new Response(JSON.stringify(handler.response), {
          status: handler.status ?? 200,
          headers: {
            "Content-Type": "application/json",
            ...handler.headers,
          },
        });
      }
    }

    return new Response("Not Found", { status: 404 });
  };
}

const BASE_OPTIONS: Omit<ScraperOptions, "fetch"> = {
  target: "my-org",
  pathPattern: ".checkstack/**/*.yaml",
  authToken: "ghp_test_token",
  logger: mockLogger,
};

describe("githubScraper", () => {
  it("discovers files from a single repo target", async () => {
    const mockFetch = createMockFetch([
      {
        pattern: /repos\/my-org\/my-repo\/git\/trees/,
        response: {
          sha: "abc",
          tree: [
            { path: ".checkstack/systems.yaml", type: "blob" },
            { path: "README.md", type: "blob" },
            { path: "src", type: "tree" },
          ],
          truncated: false,
        },
      },
      {
        pattern: /repos\/my-org\/my-repo\/contents\//,
        response: {
          content: btoa("apiVersion: checkstack.dev/v1"),
          encoding: "base64",
        },
      },
      {
        pattern: /repos\/my-org\/my-repo$/,
        response: { full_name: "my-org/my-repo", default_branch: "main" },
      },
    ]);

    const { files } = await githubScraper.discoverFiles({
      ...BASE_OPTIONS,
      target: "my-org/my-repo",
      fetch: mockFetch,
    });

    expect(files).toHaveLength(1);
    expect(files[0].repository).toBe("my-org/my-repo");
    expect(files[0].filePath).toBe(".checkstack/systems.yaml");
    expect(files[0].content).toBe("apiVersion: checkstack.dev/v1");
    expect(files[0].branch).toBe("main");
  });

  it("enumerates repos from an org target", async () => {
    const mockFetch = createMockFetch([
      {
        pattern: "orgs/my-org/repos",
        response: [
          { full_name: "my-org/repo-a", default_branch: "main" },
          { full_name: "my-org/repo-b", default_branch: "develop" },
        ],
      },
      {
        pattern: "my-org/repo-a/git/trees",
        response: {
          sha: "abc",
          tree: [{ path: ".checkstack/sys.yaml", type: "blob" }],
          truncated: false,
        },
      },
      {
        pattern: "my-org/repo-b/git/trees",
        response: { sha: "def", tree: [], truncated: false },
      },
      {
        pattern: "repo-a/contents",
        response: { content: btoa("yaml-content"), encoding: "base64" },
      },
    ]);

    const { files } = await githubScraper.discoverFiles({
      ...BASE_OPTIONS,
      fetch: mockFetch,
    });

    expect(files).toHaveLength(1);
    expect(files[0].repository).toBe("my-org/repo-a");
    expect(files[0].branch).toBe("main");
  });

  it("falls back to user endpoint when org returns 404", async () => {
    let userEndpointCalled = false;

    const mockFetch = createMockFetch([
      {
        pattern: "orgs/my-user/repos",
        response: { message: "Not Found" },
        status: 404,
      },
      {
        pattern: "users/my-user/repos",
        response: [
          { full_name: "my-user/personal-repo", default_branch: "main" },
        ],
      },
      {
        pattern: "personal-repo/git/trees",
        response: { sha: "abc", tree: [], truncated: false },
      },
    ]);

    // Wrap to detect user endpoint call
    const wrappedFetch: FetchFn = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("users/my-user")) userEndpointCalled = true;
      return mockFetch(input, init);
    };

    await githubScraper.discoverFiles({
      ...BASE_OPTIONS,
      target: "my-user",
      fetch: wrappedFetch,
    });

    expect(userEndpointCalled).toBe(true);
  });

  it("filters files using minimatch pattern", async () => {
    const mockFetch = createMockFetch([
      {
        pattern: /repos\/my-org\/repo\/git\/trees/,
        response: {
          sha: "abc",
          tree: [
            { path: ".checkstack/systems.yaml", type: "blob" },
            { path: ".checkstack/deep/nested.yaml", type: "blob" },
            { path: "other/file.yaml", type: "blob" },
            { path: ".checkstack/readme.md", type: "blob" },
          ],
          truncated: false,
        },
      },
      {
        pattern: /repos\/my-org\/repo\/contents\//,
        response: { content: btoa("content"), encoding: "base64" },
      },
      {
        pattern: /repos\/my-org\/repo$/,
        response: { full_name: "my-org/repo", default_branch: "main" },
      },
    ]);

    const { files } = await githubScraper.discoverFiles({
      ...BASE_OPTIONS,
      target: "my-org/repo",
      fetch: mockFetch,
    });

    // Should match .checkstack/**/*.yaml only
    expect(files).toHaveLength(2);
    expect(files[0].filePath).toBe(".checkstack/systems.yaml");
    expect(files[1].filePath).toBe(".checkstack/deep/nested.yaml");
  });

  it("handles pagination via Link header", async () => {
    const mockFetch: FetchFn = async (input) => {
      const url = typeof input === "string" ? input : input.toString();

      if (url.includes("orgs/big-org/repos") && !url.includes("page=2")) {
        return new Response(
          JSON.stringify([
            { full_name: "big-org/repo-1", default_branch: "main" },
          ]),
          {
            headers: {
              "Content-Type": "application/json",
              Link: '<https://api.github.com/orgs/big-org/repos?per_page=100&page=2>; rel="next"',
            },
          },
        );
      }

      if (url.includes("page=2")) {
        return new Response(
          JSON.stringify([
            { full_name: "big-org/repo-2", default_branch: "main" },
          ]),
          { headers: { "Content-Type": "application/json" } },
        );
      }

      if (url.includes("git/trees")) {
        return new Response(
          JSON.stringify({ sha: "abc", tree: [], truncated: false }),
          { headers: { "Content-Type": "application/json" } },
        );
      }

      return new Response("Not Found", { status: 404 });
    };

    const { files } = await githubScraper.discoverFiles({
      ...BASE_OPTIONS,
      target: "big-org",
      fetch: mockFetch,
    });

    // Both repos processed but no matching files
    expect(files).toHaveLength(0);
  });

  it("reads the other files when one fails, and names the one it could not read", async () => {
    const mockFetch: FetchFn = async (input) => {
      const url = typeof input === "string" ? input : input.toString();

      // Content requests
      if (url.includes("contents/") && url.includes("bad.yaml")) {
        return new Response("Internal Server Error", { status: 500 });
      }
      if (url.includes("contents/") && url.includes("good.yaml")) {
        return new Response(
          JSON.stringify({ content: btoa("good"), encoding: "base64" }),
          { headers: { "Content-Type": "application/json" } },
        );
      }

      // Tree request
      if (url.includes("git/trees")) {
        return new Response(
          JSON.stringify({
            sha: "abc",
            tree: [
              { path: ".checkstack/good.yaml", type: "blob" },
              { path: ".checkstack/bad.yaml", type: "blob" },
            ],
            truncated: false,
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      }

      // Repo metadata (must be last — matches broadly)
      if (url.includes("repos/my-org/repo")) {
        return new Response(
          JSON.stringify({ full_name: "my-org/repo", default_branch: "main" }),
          { headers: { "Content-Type": "application/json" } },
        );
      }

      return new Response("Not Found", { status: 404 });
    };

    const { files, unread } = await githubScraper.discoverFiles({
      ...BASE_OPTIONS,
      target: "my-org/repo",
      fetch: mockFetch,
    });

    // Only the good file should be returned
    expect(files).toHaveLength(1);
    expect(files[0].filePath).toBe(".checkstack/good.yaml");
    expect(unread).toEqual([
      {
        repository: "my-org/repo",
        filePath: ".checkstack/bad.yaml",
        reason: expect.stringContaining("500"),
      },
    ]);
  });

  it("uses custom baseUrl for enterprise installations", async () => {
    const enterpriseUrl = "https://github.acme.corp/api/v3";
    const requestedUrls: string[] = [];

    const mockFetch: FetchFn = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      requestedUrls.push(url);

      if (url.includes("git/trees")) {
        return new Response(
          JSON.stringify({
            sha: "abc",
            tree: [{ path: ".checkstack/sys.yaml", type: "blob" }],
            truncated: false,
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      }

      if (url.includes("contents/")) {
        return new Response(
          JSON.stringify({ content: btoa("yaml"), encoding: "base64" }),
          { headers: { "Content-Type": "application/json" } },
        );
      }

      if (url.includes("repos/acme/infra")) {
        return new Response(
          JSON.stringify({ full_name: "acme/infra", default_branch: "main" }),
          { headers: { "Content-Type": "application/json" } },
        );
      }

      return new Response("Not Found", { status: 404 });
    };

    const { files } = await githubScraper.discoverFiles({
      ...BASE_OPTIONS,
      target: "acme/infra",
      baseUrl: enterpriseUrl,
      fetch: mockFetch,
    });

    expect(files).toHaveLength(1);
    // All requests should use the enterprise URL, not api.github.com
    for (const url of requestedUrls) {
      expect(url).toStartWith(enterpriseUrl);
    }
  });
  it("works without auth token and does not send Authorization header", async () => {
    const capturedHeaders: Record<string, string>[] = [];

    const mockFetch: FetchFn = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const headers = init?.headers as Record<string, string> | undefined;
      if (headers) {
        capturedHeaders.push(headers);
      }

      if (url.includes("git/trees")) {
        return new Response(
          JSON.stringify({
            sha: "abc",
            tree: [{ path: ".checkstack/sys.yaml", type: "blob" }],
            truncated: false,
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      }

      if (url.includes("contents/")) {
        return new Response(
          JSON.stringify({ content: btoa("yaml"), encoding: "base64" }),
          { headers: { "Content-Type": "application/json" } },
        );
      }

      if (url.includes("repos/public-org/repo")) {
        return new Response(
          JSON.stringify({
            full_name: "public-org/repo",
            default_branch: "main",
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      }

      return new Response("Not Found", { status: 404 });
    };

    const { files } = await githubScraper.discoverFiles({
      target: "public-org/repo",
      pathPattern: ".checkstack/**/*.yaml",
      logger: mockLogger,
      fetch: mockFetch,
    });

    expect(files).toHaveLength(1);
    // Verify no Authorization header was sent
    for (const headers of capturedHeaders) {
      expect(headers.Authorization).toBeUndefined();
    }
  });

  const REPO = { full_name: "my-org/repo", default_branch: "main" };
  const TREE = {
    sha: "abc",
    tree: [{ path: ".checkstack/a.yaml", type: "blob" }],
    truncated: false,
  };
  const discoverRepo = (
    handlers: Parameters<typeof createMockFetch>[0],
    target = "my-org/repo",
  ) =>
    githubScraper.discoverFiles({
      ...BASE_OPTIONS,
      target,
      fetch: createMockFetch(handlers),
    });

  it("keeps characters outside ASCII", async () => {
    const content = "title: Größe 日本 🚀\n";
    const { files } = await discoverRepo([
      {
        pattern: "/contents/",
        response: { content: Buffer.from(content, "utf8").toString("base64"), encoding: "base64" },
      },
      { pattern: "/git/trees/", response: TREE },
      { pattern: "/repos/my-org/repo", response: REPO },
    ]);
    expect(files[0]?.content).toBe(content);
  });

  it("reports a repository whose list of files fails", async () => {
    const { files, unread } = await discoverRepo([
      { pattern: "/git/trees/", response: {}, status: 502 },
      { pattern: "/repos/my-org/repo", response: REPO },
    ]);
    expect(files).toEqual([]);
    expect(unread).toEqual([
      { repository: "my-org/repo", reason: expect.stringContaining("502") },
    ]);
  });

  it("reports a list of files that GitHub cut off, and reads what it has", async () => {
    const { files, unread } = await discoverRepo([
      { pattern: "/contents/", response: { content: btoa("a: 1"), encoding: "base64" } },
      { pattern: "/git/trees/", response: { ...TREE, truncated: true } },
      { pattern: "/repos/my-org/repo", response: REPO },
    ]);
    expect(files).toHaveLength(1);
    expect(unread).toEqual([
      { repository: "my-org/repo", reason: expect.stringContaining("too large") },
    ]);
  });

  /** Serves a repository as folders whose recursive list is cut off when `huge`. */
  const largeRepo = (folders: Record<string, { items: string[]; huge?: boolean }>) => {
    const listed: string[] = [];
    const fetchFn: FetchFn = async (input) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const ref = /\/git\/trees\/(.+)$/.exec(url.pathname)?.[1];
      if (ref === undefined) {
        return Response.json(
          url.pathname.includes("/contents/")
            ? { content: btoa("a: 1"), encoding: "base64" }
            : REPO,
        );
      }
      const name = ref === "main" ? "root" : ref;
      const recursive = url.searchParams.has("recursive");
      if (recursive) listed.push(name);
      const { items, huge = false } = folders[name]!;
      return Response.json({
        sha: name,
        tree:
          recursive && huge
            ? []
            : items.map((path) =>
                path in folders
                  ? { path, sha: path, type: "tree" }
                  : { path, sha: `sha-${path}`, type: "blob" },
              ),
        truncated: recursive && huge,
      });
    };
    return {
      listed,
      discover: (pathPattern: string) =>
        githubScraper.discoverFiles({
          ...BASE_OPTIONS,
          target: "my-org/repo",
          pathPattern,
          fetch: fetchFn,
        }),
    };
  };

  it("reads a repository that is too large for one list, folder by folder", async () => {
    const { listed, discover } = largeRepo({
      root: { items: ["top.yaml", ".checkstack", "src"], huge: true },
      ".checkstack": { items: ["teams"], huge: true },
      teams: { items: ["a.yaml", "deep/b.yaml", "readme.md"] },
      src: { items: ["c.yaml"] },
    });
    const narrow = await discover(".checkstack/**/*.yaml");
    expect(narrow.unread).toEqual([]);
    expect(narrow.files.map((f) => f.filePath)).toEqual([
      ".checkstack/teams/a.yaml",
      ".checkstack/teams/deep/b.yaml",
    ]);
    // Folders that cannot hold a match are left alone.
    expect(listed).toEqual(["root", ".checkstack", "teams"]);

    const wide = await discover("**/*.yaml");
    expect(wide.unread).toEqual([]);
    expect(wide.files.map((f) => f.filePath)).toEqual(["top.yaml", "src/c.yaml"]);
  });

  it("enters every folder for a negated path pattern", async () => {
    const { discover } = largeRepo({
      root: { items: ["readme.md", "src"], huge: true },
      src: { items: ["a.yaml", "b.md"] },
    });
    const { files, unread } = await discover("!**/*.md");
    expect(unread).toEqual([]);
    expect(files.map((f) => f.filePath)).toEqual(["src/a.yaml"]);
  });

  it("gives up on a repository that takes too many requests, and says so", async () => {
    const names = Array.from({ length: MAX_TREE_REQUESTS_PER_REPO }, (_, i) => `d${i}`);
    const { listed, discover } = largeRepo({
      root: { items: names, huge: true },
      ...Object.fromEntries(names.map((name) => [name, { items: [] }])),
    });
    const { unread } = await discover("**/*.yaml");
    expect(unread).toEqual([
      { repository: "my-org/repo", reason: expect.stringContaining("too large") },
    ]);
    expect(listed.length).toBeLessThan(MAX_TREE_REQUESTS_PER_REPO);
  });

  it("reads a file over 1 MB, which GitHub only sends raw", async () => {
    const serve = createMockFetch([
      { pattern: "/contents/", response: { content: "", encoding: "none" } },
      { pattern: "/git/trees/", response: TREE },
      { pattern: "/repos/my-org/repo", response: REPO },
    ]);
    const { files, unread } = await githubScraper.discoverFiles({
      ...BASE_OPTIONS,
      target: "my-org/repo",
      fetch: async (input, init) =>
        new Headers(init?.headers).get("Accept") === "application/vnd.github.raw+json"
          ? new Response("title: Größe\n")
          : serve(input, init),
    });
    expect(unread).toEqual([]);
    expect(files.map((f) => f.content)).toEqual(["title: Größe\n"]);
  });

  it("reports a file whose content GitHub does not send", async () => {
    const { files, unread } = await discoverRepo([
      { pattern: "/contents/", response: {} },
      { pattern: "/git/trees/", response: TREE },
      { pattern: "/repos/my-org/repo", response: REPO },
    ]);
    expect(files).toEqual([]);
    expect(unread[0]).toMatchObject({ filePath: ".checkstack/a.yaml" });
  });

  it("treats an empty repository as read, but no other conflict", async () => {
    const discover = (message: string) =>
      discoverRepo([
        { pattern: "/git/trees/", response: { message }, status: 409 },
        { pattern: "/repos/my-org/repo", response: REPO },
      ]);
    expect(await discover("Git Repository is empty.")).toEqual({ files: [], unread: [] });
    expect((await discover("Conflict")).unread).toHaveLength(1);
  });

  describe("a user as the target", () => {
    const NO_ORG = { pattern: "/orgs/", response: {}, status: 404 };
    const discoverUser = async (user: { response: unknown; status?: number; headers?: Record<string, string> }) => {
      const requested: string[] = [];
      const answer = createMockFetch([
        NO_ORG,
        { pattern: /\/user$/, ...user },
        { pattern: /repos\?/, response: [] },
      ]);
      const run = githubScraper.discoverFiles({
        ...BASE_OPTIONS,
        target: "Jane",
        fetch: async (input, init) => {
          requested.push(new URL(String(input)).pathname);
          return answer(input, init);
        },
      });
      return { run, requested };
    };

    it("lists the private repositories too when the token is the user's own", async () => {
      const { run, requested } = await discoverUser({ response: { login: "jane" } });
      await run;
      expect(requested.at(-1)).toBe("/user/repos");
    });

    it.each([
      ["somebody else's token", { response: { login: "bob" } }],
      ["the token of an app", { response: { message: "Resource not accessible by integration" }, status: 403 }],
    ])("lists the public ones with %s", async (_name, user) => {
      const { run, requested } = await discoverUser(user);
      await run;
      expect(requested.at(-1)).toBe("/users/Jane/repos");
    });

    it.each([
      ["a server error", { response: {}, status: 500 }],
      ["a refusal for another reason", { response: { message: "You have exceeded a secondary rate limit" }, status: 403 }],
      ["a rate limit", { response: {}, status: 403, headers: { "X-RateLimit-Remaining": "0" } }],
    ])("fails on %s instead of listing fewer repositories", async (_name, user) => {
      const { run } = await discoverUser(user);
      await expect(run).rejects.toThrow("GitHub API error reading the token's user");
    });
  });
});
