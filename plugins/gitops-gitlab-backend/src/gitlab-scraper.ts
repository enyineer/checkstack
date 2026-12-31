import { boundedFetch } from "@checkstack/backend-api";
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

const DEFAULT_GITLAB_API_URL = "https://gitlab.com/api/v4";

// ─── GitLab API Types ──────────────────────────────────────────────────────

interface GitLabProject {
  id: number;
  path_with_namespace: string;
  /** Null for an empty repository, absent when the token may not read the code. */
  default_branch?: string | null;
  empty_repo?: boolean;
  repository_access_level?: string;
}

interface GitLabTreeItem {
  id: string;
  name: string;
  type: "blob" | "tree";
  path: string;
}

/** A failed request, with what GitLab said about it. */
class GitLabRequestError extends Error {
  readonly status: number;
  readonly body: string;
  constructor({ response, url, body }: { response: Response; url: string; body: string }) {
    super(`GitLab API error: ${response.status} ${response.statusText} (${url})`);
    this.name = "GitLabRequestError";
    this.status = response.status;
    this.body = body;
  }
}

// ─── Helpers ───────────────────────────────────────────────────────────────

/**
 * Makes an authenticated request to the GitLab API.
 */
async function gitlabFetch(params: {
  url: string;
  authToken?: string;
  fetchFn: FetchFn;
}): Promise<Response> {
  const { url, authToken, fetchFn } = params;
  const headers: Record<string, string> = {};
  if (authToken) {
    headers["PRIVATE-TOKEN"] = authToken;
  }
  return fetchFn(url, { headers });
}

/**
 * Paginates through a GitLab API endpoint that uses `x-next-page` header.
 */
async function paginateGitLab<T>(params: {
  initialUrl: string;
  authToken?: string;
  fetchFn: FetchFn;
}): Promise<T[]> {
  const { initialUrl, authToken, fetchFn } = params;
  const results: T[] = [];
  let url: string | undefined = initialUrl;

  while (url) {
    const response = await gitlabFetch({ url, authToken, fetchFn });
    if (!response.ok) {
      throw new GitLabRequestError({ response, url, body: await response.text() });
    }

    const data = (await response.json()) as T[];
    results.push(...data);

    const nextPage = response.headers.get("x-next-page");
    if (nextPage && nextPage.trim() !== "") {
      // Build next page URL
      const urlObj: URL = new URL(url);
      urlObj.searchParams.set("page", nextPage);
      url = urlObj.toString();
    } else {
      url = undefined;
    }
  }

  return results;
}

// ─── Core Logic ────────────────────────────────────────────────────────────

/**
 * Enumerates projects for a group target (including subgroups).
 */
async function enumerateProjects(params: {
  target: string;
  authToken?: string;
  fetchFn: FetchFn;
  apiUrl: string;
}): Promise<GitLabProject[]> {
  const { target, authToken, fetchFn, apiUrl } = params;
  const encodedTarget = encodeURIComponent(target);
  const url = `${apiUrl}/groups/${encodedTarget}/projects?include_subgroups=true&per_page=100`;
  return paginateGitLab<GitLabProject>({ initialUrl: url, authToken, fetchFn });
}

/** Whether a project has no files at all: an empty or a switched off repository. */
const hasNoFiles = (project: GitLabProject): boolean =>
  project.empty_repo === true ||
  project.repository_access_level === "disabled" ||
  project.default_branch === null;

/**
 * GitLab answers 404 for the tree of an empty repository. The same status for a
 * project the token may not read says so differently ("404 Project Not Found").
 */
const isEmptyRepositoryError = (error: unknown): boolean =>
  error instanceof GitLabRequestError &&
  error.status === 404 &&
  /tree not found|invalid revision/i.test(error.body);

/**
 * Gets the file tree for a project and filters paths using minimatch.
 */
async function getMatchingFiles(params: {
  project: GitLabProject;
  branch: string;
  pathPattern: string;
  authToken?: string;
  fetchFn: FetchFn;
  apiUrl: string;
}): Promise<string[]> {
  const { project, branch, pathPattern, authToken, fetchFn, apiUrl } = params;

  const url = `${apiUrl}/projects/${project.id}/repository/tree?recursive=true&ref=${encodeURIComponent(branch)}&per_page=100`;
  let items: GitLabTreeItem[];
  try {
    items = await paginateGitLab<GitLabTreeItem>({
      initialUrl: url,
      authToken,
      fetchFn,
    });
  } catch (error) {
    if (isEmptyRepositoryError(error)) return [];
    throw error;
  }

  return items
    .filter((item) => item.type === "blob")
    .map((item) => item.path)
    .filter((path) => minimatch(path, pathPattern));
}

/**
 * Fetches the raw content of a file from a GitLab project.
 */
async function fetchFileContent(params: {
  projectId: number;
  filePath: string;
  branch: string;
  authToken?: string;
  fetchFn: FetchFn;
  apiUrl: string;
}): Promise<string> {
  const { projectId, filePath, branch, authToken, fetchFn, apiUrl } = params;
  const encodedPath = encodeURIComponent(filePath);
  const url = `${apiUrl}/projects/${projectId}/repository/files/${encodedPath}/raw?ref=${encodeURIComponent(branch)}`;
  const response = await gitlabFetch({ url, authToken, fetchFn });

  if (!response.ok) {
    throw new Error(
      `GitLab API error fetching ${filePath} from project ${projectId}: ${response.status} ${response.statusText}`,
    );
  }

  return response.text();
}

// ─── Scraper ───────────────────────────────────────────────────────────────

/**
 * GitLab scraper implementation.
 *
 * Supports:
 * - Group target: enumerates all projects including subgroups with pagination
 * - Single project target: `group/project` format
 * - Default branch resolution per-project
 * - Recursive tree walking with minimatch filtering
 * - Custom base URL for self-managed GitLab instances
 */
export const gitlabScraper: Scraper = {
  async discoverFiles(options: ScraperOptions): Promise<DiscoveryResult> {
    const {
      target,
      pathPattern,
      authToken,
      baseUrl,
      logger,
      fetch: fetchFn = boundedFetch,
    } = options;

    const apiUrl = baseUrl ?? DEFAULT_GITLAB_API_URL;
    const isSingleProject = target.includes("/");
    const files: DiscoveredFile[] = [];
    const unread: UnreadSource[] = [];

    let projects: GitLabProject[];

    if (isSingleProject) {
      // Single project mode: fetch project metadata directly
      const encodedTarget = encodeURIComponent(target);
      const url = `${apiUrl}/projects/${encodedTarget}`;
      const response = await gitlabFetch({ url, authToken, fetchFn });
      if (!response.ok) {
        throw new Error(
          `GitLab API error fetching project ${target}: ${response.status} ${response.statusText}`,
        );
      }
      projects = [(await response.json()) as GitLabProject];
    } else {
      projects = await enumerateProjects({
        target,
        authToken,
        fetchFn,
        apiUrl,
      });
    }

    logger.debug(
      `GitLab scraper: found ${projects.length} project(s) for target "${target}"`,
    );

    for (const project of projects) {
      if (hasNoFiles(project)) continue;
      try {
        const branch = project.default_branch;
        if (!branch) {
          throw new Error("The token may not read the code of this project");
        }
        const matchingPaths = await getMatchingFiles({
          project,
          branch,
          pathPattern,
          authToken,
          fetchFn,
          apiUrl,
        });

        logger.debug(
          `GitLab scraper: ${matchingPaths.length} matching file(s) in ${project.path_with_namespace}`,
        );

        for (const filePath of matchingPaths) {
          try {
            const content = await fetchFileContent({
              projectId: project.id,
              filePath,
              branch,
              authToken,
              fetchFn,
              apiUrl,
            });

            files.push({
              repository: project.path_with_namespace,
              filePath,
              content,
              branch,
            });
          } catch (error) {
            unread.push({
              repository: project.path_with_namespace,
              filePath,
              reason: extractErrorMessage(error),
            });
          }
        }
      } catch (error) {
        unread.push({
          repository: project.path_with_namespace,
          reason: extractErrorMessage(error),
        });
      }
    }

    return { files, unread };
  },
};
