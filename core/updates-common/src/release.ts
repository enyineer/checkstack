import { z } from "zod";
import { compareVersions, isNewer, parseVersion } from "./version";

/** Which releases count for the update check. */
export const ReleaseLineSchema = z.enum(["stable", "rc"]);
export type ReleaseLine = z.infer<typeof ReleaseLineSchema>;

/**
 * The fields of a GitHub release the update check reads. Everything else in
 * the response is ignored.
 */
export const GithubReleaseSchema = z.object({
  tag_name: z.string(),
  name: z.string().nullable().optional(),
  html_url: z.string(),
  prerelease: z.boolean(),
  draft: z.boolean(),
  published_at: z.string().nullable().optional(),
});
export type GithubRelease = z.infer<typeof GithubReleaseSchema>;

export const GithubReleasesSchema = z.array(GithubReleaseSchema);

/** One release considered on the chosen line. */
export interface CandidateRelease {
  /** The release tag, e.g. `v1.0.1` or `v1.0.0-rc.7`. */
  tag: string;
  url: string;
  prerelease: boolean;
}

/**
 * The newest release on the chosen line. Drafts are ignored. On the `stable`
 * line prereleases are ignored; on the `rc` line both count. A release whose
 * tag cannot be parsed is skipped (never guessed). Pure.
 */
export function selectNewestRelease({
  releases,
  releaseLine,
}: {
  releases: readonly GithubRelease[];
  releaseLine: ReleaseLine;
}): CandidateRelease | null {
  let best: CandidateRelease | null = null;
  for (const release of releases) {
    if (release.draft) continue;
    if (releaseLine === "stable" && release.prerelease) continue;
    if (parseVersion(release.tag_name) === null) continue;
    if (best === null || compareVersions(release.tag_name, best.tag) === 1) {
      best = {
        tag: release.tag_name,
        url: release.html_url,
        prerelease: release.prerelease,
      };
    }
  }
  return best;
}

/** The verdict of one update check, before it is stamped with a time. */
export interface UpdateEvaluation {
  outcome: "ok" | "error";
  /** The newest release on the line, or null when there is none. */
  latestVersion: string | null;
  updateAvailable: boolean;
  url: string | null;
  /** A short reason when `outcome` is `error` (e.g. `unparsable-version`). */
  reason: string | null;
}

/**
 * Decide whether an update is available. Pure: takes the releases GitHub
 * returned and the running version. An unparsable RUNNING version yields an
 * `error` outcome (shown as "unknown"), never a false "update available".
 */
export function evaluateUpdateCheck({
  releases,
  releaseLine,
  runningVersion,
}: {
  releases: readonly GithubRelease[];
  releaseLine: ReleaseLine;
  runningVersion: string;
}): UpdateEvaluation {
  if (parseVersion(runningVersion) === null) {
    return {
      outcome: "error",
      latestVersion: null,
      updateAvailable: false,
      url: null,
      reason: "unparsable-version",
    };
  }
  const newest = selectNewestRelease({ releases, releaseLine });
  if (newest === null) {
    // Nothing to compare with is "unknown", never "up to date".
    return {
      outcome: "error",
      latestVersion: null,
      updateAvailable: false,
      url: null,
      reason: "no-release-found",
    };
  }
  return {
    outcome: "ok",
    latestVersion: newest.tag,
    updateAvailable: isNewer({ candidate: newest.tag, running: runningVersion }),
    url: newest.url,
    reason: null,
  };
}
