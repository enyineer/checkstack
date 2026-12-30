import {
  GithubReleasesSchema,
  evaluateUpdateCheck,
  type GithubRelease,
  type ReleaseLine,
  type UpdateCheckResult,
} from "@checkstack/updates-common";
import { extractErrorMessage } from "@checkstack/common";

/** How long one GitHub request may take before it is aborted. */
export const RELEASES_TIMEOUT_MS = 10_000;

/** The one media type the update check asks GitHub for. */
export const GITHUB_ACCEPT = "application/vnd.github+json";

/** The User-Agent the update check identifies itself with. */
export function updateCheckUserAgent({ version }: { version: string }): string {
  return `checkstack-update-check/${version}`;
}

/** A fetch that returns a JSON body and an `ok`/`status`. */
export type JsonFetch = (
  input: string,
  init: RequestInit,
) => Promise<Pick<Response, "ok" | "status" | "json">>;

/**
 * Ask the releases endpoint for releases and validate the response. The
 * response is parsed with zod, so an unexpected shape fails here rather than
 * downstream.
 */
export async function fetchReleases({
  fetch: send,
  url,
  version,
}: {
  fetch: JsonFetch;
  url: string;
  version: string;
}): Promise<GithubRelease[]> {
  const response = await send(url, {
    method: "GET",
    headers: {
      Accept: GITHUB_ACCEPT,
      "User-Agent": updateCheckUserAgent({ version }),
    },
    signal: AbortSignal.timeout(RELEASES_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`http-${response.status}`);
  }
  const json: unknown = await response.json();
  return GithubReleasesSchema.parse(json);
}

/** A short machine-readable reason for a failed check. */
function reasonFromError(error: unknown): string {
  const name =
    typeof error === "object" && error !== null && "name" in error
      ? String(error.name)
      : "";
  if (name === "TimeoutError" || name === "AbortError") return "timeout";
  if (name === "ZodError") return "invalid-response";
  const message = extractErrorMessage(error);
  if (/^http-\d+$/.test(message)) return message;
  return "network-error";
}

/**
 * Run one update check: fetch the releases, decide whether a newer release is
 * available, and stamp the result with the time. A network or parse failure
 * becomes an `error` result (never thrown), so the status always has an
 * answer.
 */
export async function performCheck({
  fetch,
  url,
  releaseLine,
  runningVersion,
  now = () => new Date(),
}: {
  fetch: JsonFetch;
  url: string;
  releaseLine: ReleaseLine;
  runningVersion: string;
  now?: () => Date;
}): Promise<UpdateCheckResult> {
  const checkedAt = now().toISOString();
  try {
    const releases = await fetchReleases({ fetch, url, version: runningVersion });
    const evaluation = evaluateUpdateCheck({
      releases,
      releaseLine,
      runningVersion,
    });
    return { checkedAt, ...evaluation };
  } catch (error) {
    return {
      checkedAt,
      outcome: "error",
      latestVersion: null,
      updateAvailable: false,
      url: null,
      reason: reasonFromError(error),
    };
  }
}
