import type { Logger } from "@checkstack/common";

/**
 * A fetch function compatible with the standard Fetch API.
 * We use a custom type alias instead of `typeof globalThis.fetch` because Bun's
 * native fetch includes a non-standard `preconnect` method that breaks mock implementations.
 */
export type FetchFn = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

/**
 * A file discovered by a scraper from a Git provider.
 */
export interface DiscoveredFile {
  /** Full repository identifier (e.g., "my-org/my-repo"). */
  repository: string;
  /** Path to the file within the repository. */
  filePath: string;
  /** Raw file content (decoded from base64 if needed). */
  content: string;
  /** The branch the file was read from. */
  branch: string;
}

/**
 * Options passed to a scraper's discoverFiles method.
 */
export interface ScraperOptions {
  /** Target: org/user name or "owner/repo" for single-repo mode. */
  target: string;
  /** Glob pattern for matching file paths (e.g., ".checkstack/**\/*.yaml"). */
  pathPattern: string;
  /** Decrypted auth token for the Git provider API. Optional for public repos. */
  authToken?: string;
  /** Custom API base URL for enterprise/on-prem installations. */
  baseUrl?: string;
  /**
   * The provider's type-specific config (plan v2, decision 3): the JSON
   * `config` column with its secret fields decrypted. A Backstage provider
   * reads its namespace/kind allow-list here.
   */
  config?: Record<string, unknown>;
  /** Logger for diagnostic output. */
  logger: Logger;
  /** Optional fetch override (defaults to global fetch). Used for testing. */
  fetch?: FetchFn;
}

/** Something a scraper should have read, but could not. */
export interface UnreadSource {
  /** The repository, named like {@link DiscoveredFile.repository}. */
  repository: string;
  /** The file. Absent when the repository's file list itself is incomplete. */
  filePath?: string;
  /** Why it could not be read, in words a person can act on. */
  reason: string;
}

/** What one run of a scraper found. */
export interface DiscoveryResult {
  /** Every matching file that could be read. */
  files: DiscoveredFile[];
  /**
   * Everything that could not be read: a repository whose listing failed or
   * was cut off, a file whose download failed. While this is not empty, the
   * sync applies `files` but removes nothing, because a missing file may just
   * be one that was not read. A repository that is really empty is not unread.
   */
  unread: UnreadSource[];
}

/**
 * Interface for Git provider scrapers.
 * Each provider type (GitHub, GitLab) implements this interface.
 */
export interface Scraper {
  /**
   * Discover all YAML descriptor files matching the configured path pattern.
   * Throws when the source as a whole cannot be read (no list of repositories);
   * a failure of one repository or file goes into `unread`.
   */
  discoverFiles(options: ScraperOptions): Promise<DiscoveryResult>;
}
