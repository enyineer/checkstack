/**
 * Link to a file in GitHub's web UI. The URL points at the file on the default
 * branch via the `HEAD` ref, so the branch name is not needed; GitHub resolves
 * `HEAD` server-side for blob URLs. Returns `null` when no stable URL can be
 * built (a self-hosted API base URL this type does not recognize, a malformed
 * `repository`, a traversal in the path): the UI then shows the raw
 * repository and path as text.
 */
export interface GitHubSourceUrlInput {
  /** The provider's `baseUrl` (API base); null for public github.com. */
  baseUrl: string | null;
  /** `owner/repo`. */
  repository: string;
  filePath: string;
}

const PUBLIC_HOST = "https://github.com";

/** The web host behind an API base URL, or null when it is not a known API path. */
function webHostOf({ baseUrl }: { baseUrl: string }): string | null {
  // Only the well-known API path suffixes are stripped. Anything else is
  // untrusted: better to fall back to text than to build a broken link.
  try {
    const url = new URL(baseUrl);
    // api.github.com -> github.com (the public host has no API path component)
    if (url.host === "api.github.com") return PUBLIC_HOST;
    // GitHub Enterprise: https://github.example.com/api/v3
    if (url.pathname.replace(/\/$/, "") === "/api/v3") {
      return `${url.protocol}//${url.host}`;
    }
    return null;
  } catch {
    return null;
  }
}

const encodeSegments = ({ value }: { value: string }) =>
  value
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");

export const deriveGitHubSourceUrl = ({
  baseUrl,
  repository,
  filePath,
}: GitHubSourceUrlInput): string | null => {
  if (!repository || !filePath) return null;
  if (repository.includes("..") || filePath.includes("..")) return null;
  const host = baseUrl ? webHostOf({ baseUrl }) : PUBLIC_HOST;
  if (!host) return null;
  const file = encodeSegments({ value: filePath.replace(/^\/+/, "") });
  return `${host}/${encodeSegments({ value: repository })}/blob/HEAD/${file}`;
};
