import { minimatch } from "minimatch";
import { extractErrorMessage } from "@checkstack/common";
import type {
  DiscoveredFile,
  DiscoveryResult,
  UnreadSource,
  ScraperOptions,
  Scraper,
  FetchFn,
} from "@checkstack/gitops-backend-api";

const DEFAULT_GITHUB_API_URL = "https://api.github.com";

// ─── GitHub API Types ──────────────────────────────────────────────────────

interface GitHubRepo {
  full_name: string;
  default_branch: string;
}

interface GitHubUser {
  login: string;
}

interface GitHubTreeItem {
  path: string;
  type: "blob" | "tree";
}

interface GitHubTreeResponse {
  sha: string;
  tree: GitHubTreeItem[];
  truncated: boolean;
}

interface GitHubContentResponse {
  /** Absent for something that is not a file, e.g. a link to a folder. */
  content?: string;
  /** `none` for a file GitHub does not send here (over 1 MB). */
  encoding?: string;
}

// ─── Helpers ───────────────────────────────────────────────────────────────

/**
 * Parses the GitHub `Link` header for pagination.
 * Returns the URL for the next page, or undefined if there is none.
 */
export function parseNextPageUrl(
  linkHeader: string | null,
): string | undefined {
  if (!linkHeader) return undefined;
  // The first match of `/<([^>]+)>;\s*rel="next"/`, scanned with `indexOf`:
  // the regex rescans to the end from every `<` when no `>` follows, which is
  // quadratic on a hostile header.
  let from = 0;
  for (;;) {
    const open = linkHeader.indexOf("<", from);
    if (open === -1) return undefined;
    const close = linkHeader.indexOf(">", open + 1);
    if (close === -1) return undefined;
    // Every `<` in [open, close) shares this `>`; the leftmost one wins.
    if (close > open + 1 && linkHeader.charAt(close + 1) === ";") {
      let rel = close + 2;
      while (rel < linkHeader.length && /\s/.test(linkHeader.charAt(rel)))
        rel++;
      if (linkHeader.startsWith('rel="next"', rel)) {
        return linkHeader.slice(open + 1, close);
      }
    }
    from = close + 1;
  }
}

/**
 * Makes an authenticated request to the GitHub API.
 */
async function githubFetch(params: {
  url: string;
  authToken?: string;
  fetchFn: FetchFn;
}): Promise<Response> {
  const { url, authToken, fetchFn } = params;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  return fetchFn(url, { headers });
}

// ─── Core Logic ────────────────────────────────────────────────────────────

/** Whether a 403 is a rate limit (it passes) and not a missing permission. */
const isRateLimit = (response: Response): boolean =>
  response.headers.has("Retry-After") ||
  response.headers.get("X-RateLimit-Remaining") === "0";

/**
 * Whether the token belongs to the user `target`. GitHub lists a user's PRIVATE
 * repositories only to that user, and only on another endpoint.
 */
async function isTokenOfUser(params: {
  target: string;
  authToken?: string;
  fetchFn: FetchFn;
  apiUrl: string;
}): Promise<boolean> {
  const { target, authToken, fetchFn, apiUrl } = params;
  if (!authToken) return false;
  const response = await githubFetch({ url: `${apiUrl}/user`, authToken, fetchFn });
  if (response.ok) {
    const user = (await response.json()) as GitHubUser;
    return user.login.toLowerCase() === target.toLowerCase();
  }
  // The token of a GitHub App has no user. Any other failure must not turn into
  // "public repositories only", or the private ones would look removed.
  const hasNoUser =
    response.status === 404 || (response.status === 403 && !isRateLimit(response));
  if (hasNoUser) return false;
  throw new Error(
    `GitHub API error reading the token's user: ${response.status} ${response.statusText}`,
  );
}

/**
 * Enumerates repositories for an org or user target.
 * Supports pagination via Link header.
 */
async function enumerateRepos(params: {
  target: string;
  authToken?: string;
  fetchFn: FetchFn;
  apiUrl: string;
}): Promise<GitHubRepo[]> {
  const { target, authToken, fetchFn, apiUrl } = params;
  const repos: GitHubRepo[] = [];

  // Try org endpoint first, fall back to user endpoint
  let url: string | undefined =
    `${apiUrl}/orgs/${encodeURIComponent(target)}/repos?per_page=100`;

  const orgResponse = await githubFetch({ url, authToken, fetchFn });

  if (orgResponse.status === 404) {
    // Not an organization: a user
    url = (await isTokenOfUser({ target, authToken, fetchFn, apiUrl }))
      ? `${apiUrl}/user/repos?affiliation=owner&per_page=100`
      : `${apiUrl}/users/${encodeURIComponent(target)}/repos?per_page=100`;
  } else if (orgResponse.ok) {
    const data = (await orgResponse.json()) as GitHubRepo[];
    repos.push(...data);
    url = parseNextPageUrl(orgResponse.headers.get("Link"));
  } else {
    throw new Error(
      `GitHub API error listing org repos: ${orgResponse.status} ${orgResponse.statusText}`,
    );
  }

  // Paginate through remaining pages (or user repos if org 404'd)
  while (url) {
    const response = await githubFetch({ url, authToken, fetchFn });
    if (!response.ok) {
      throw new Error(
        `GitHub API error listing repos: ${response.status} ${response.statusText}`,
      );
    }
    const data = (await response.json()) as GitHubRepo[];
    repos.push(...data);
    url = parseNextPageUrl(response.headers.get("Link"));
  }

  return repos;
}

/**
 * Gets the file tree for a repository using the Git Trees API.
 * Returns only blob (file) paths matching the path pattern, and whether GitHub
 * cut the list off (a very large repository).
 */
async function getMatchingFiles(params: {
  repo: GitHubRepo;
  pathPattern: string;
  authToken?: string;
  fetchFn: FetchFn;
  apiUrl: string;
}): Promise<{ paths: string[]; truncated: boolean }> {
  const { repo, pathPattern, authToken, fetchFn, apiUrl } = params;

  const url = `${apiUrl}/repos/${repo.full_name}/git/trees/${encodeURIComponent(repo.default_branch)}?recursive=1`;
  const response = await githubFetch({ url, authToken, fetchFn });

  if (response.status === 409 && /empty/i.test(await response.text())) {
    // "Git Repository is empty.": nothing to read, and nothing went wrong.
    return { paths: [], truncated: false };
  }
  if (!response.ok) {
    throw new Error(
      `GitHub API error getting tree for ${repo.full_name}: ${response.status} ${response.statusText}`,
    );
  }

  const tree = (await response.json()) as GitHubTreeResponse;

  return {
    paths: tree.tree
      .filter((item) => item.type === "blob")
      .map((item) => item.path)
      .filter((path) => minimatch(path, pathPattern)),
    truncated: tree.truncated,
  };
}

/**
 * Fetches the content of a single file from a repository.
 */
async function fetchFileContent(params: {
  repoFullName: string;
  filePath: string;
  branch: string;
  authToken?: string;
  fetchFn: FetchFn;
  apiUrl: string;
}): Promise<string> {
  const { repoFullName, filePath, branch, authToken, fetchFn, apiUrl } = params;

  const url = `${apiUrl}/repos/${repoFullName}/contents/${encodeURIComponent(filePath)}?ref=${encodeURIComponent(branch)}`;
  const response = await githubFetch({ url, authToken, fetchFn });

  if (!response.ok) {
    throw new Error(
      `GitHub API error fetching ${filePath} from ${repoFullName}: ${response.status} ${response.statusText}`,
    );
  }

  const data = (await response.json()) as GitHubContentResponse;

  if (data.encoding !== "base64" || data.content === undefined) {
    throw new Error(
      `GitHub does not return the content of ${filePath} from ${repoFullName}. It may be larger than 1 MB or not a file.`,
    );
  }
  return Buffer.from(data.content, "base64").toString("utf8");
}

// ─── Scraper ───────────────────────────────────────────────────────────────

/**
 * GitHub scraper implementation.
 *
 * Supports:
 * - Org/user target: enumerates all repos with pagination
 * - Single repo target: `owner/repo` format
 * - Default branch resolution per-repo
 * - Recursive tree walking with minimatch filtering
 * - Custom base URL for GitHub Enterprise
 */
export const githubScraper: Scraper = {
  async discoverFiles(options: ScraperOptions): Promise<DiscoveryResult> {
    const {
      target,
      pathPattern,
      authToken,
      baseUrl,
      logger,
      fetch: fetchFn = globalThis.fetch,
    } = options;

    const apiUrl = baseUrl ?? DEFAULT_GITHUB_API_URL;
    const isSingleRepo = target.includes("/");
    const files: DiscoveredFile[] = [];
    const unread: UnreadSource[] = [];

    let repos: GitHubRepo[];

    if (isSingleRepo) {
      // Single repo mode: fetch repo metadata directly
      const url = `${apiUrl}/repos/${target}`;
      const response = await githubFetch({ url, authToken, fetchFn });
      if (!response.ok) {
        throw new Error(
          `GitHub API error fetching repo ${target}: ${response.status} ${response.statusText}`,
        );
      }
      repos = [(await response.json()) as GitHubRepo];
    } else {
      repos = await enumerateRepos({ target, authToken, fetchFn, apiUrl });
    }

    logger.debug(
      `GitHub scraper: found ${repos.length} repo(s) for target "${target}"`,
    );

    for (const repo of repos) {
      try {
        const { paths: matchingPaths, truncated } = await getMatchingFiles({
          repo,
          pathPattern,
          authToken,
          fetchFn,
          apiUrl,
        });

        if (truncated) {
          unread.push({
            repository: repo.full_name,
            reason:
              "GitHub cut off the list of files because the repository is too large",
          });
        }

        logger.debug(
          `GitHub scraper: ${matchingPaths.length} matching file(s) in ${repo.full_name}`,
        );

        for (const filePath of matchingPaths) {
          try {
            const content = await fetchFileContent({
              repoFullName: repo.full_name,
              filePath,
              branch: repo.default_branch,
              authToken,
              fetchFn,
              apiUrl,
            });

            files.push({
              repository: repo.full_name,
              filePath,
              content,
              branch: repo.default_branch,
            });
          } catch (error) {
            unread.push({
              repository: repo.full_name,
              filePath,
              reason: extractErrorMessage(error),
            });
          }
        }
      } catch (error) {
        unread.push({
          repository: repo.full_name,
          reason: extractErrorMessage(error),
        });
      }
    }

    return { files, unread };
  },
};
