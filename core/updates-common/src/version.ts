/**
 * Pure semver parsing and comparison for the update check.
 *
 * Release tags look like `v1.0.0` or `v1.0.0-rc.7`. Only the parts the update
 * check needs are parsed: the numeric core and the prerelease identifiers.
 * Build metadata (`+...`) is ignored, as semver requires.
 *
 * The comparison follows the semver precedence rules, including prerelease
 * order (`1.0.0-rc.7` < `1.0.0-rc.10` < `1.0.0`). A version that cannot be
 * parsed returns `null` from {@link parseVersion} and `null` from
 * {@link compareVersions}, so a malformed tag can never read as "newer".
 *
 * @module
 */

/** A parsed version: the numeric core plus the prerelease identifiers. */
export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  /** Prerelease identifiers in order; empty for a release version. */
  prerelease: readonly (string | number)[];
}

/** `v`-prefixed or bare `major.minor.patch`, optional `-prerelease`, optional `+build`. */
const VERSION_PATTERN =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/**
 * Parse a release tag or version string. Returns `null` when the string is not
 * a version this plugin understands, so the caller can report "unknown"
 * instead of guessing.
 */
export function parseVersion(input: string): ParsedVersion | null {
  const match = VERSION_PATTERN.exec(input.trim());
  if (match === null) return null;
  const [, major, minor, patch, prerelease] = match;
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    prerelease:
      prerelease === undefined
        ? []
        : prerelease
            .split(".")
            .map((identifier) =>
              /^\d+$/.test(identifier) ? Number(identifier) : identifier,
            ),
  };
}

function comparePrerelease(
  a: readonly (string | number)[],
  b: readonly (string | number)[],
): number {
  // A version without a prerelease is HIGHER than one with it.
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0) return 1;
  if (b.length === 0) return -1;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    const x = a[i];
    const y = b[i];
    // A shorter prerelease is lower when all preceding identifiers are equal.
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (typeof x === "number" && typeof y === "number") {
      if (x !== y) return x < y ? -1 : 1;
    } else if (typeof x === "number") {
      // Numeric identifiers have lower precedence than alphanumeric ones.
      return -1;
    } else if (typeof y === "number") {
      return 1;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

/**
 * Compare two version strings. Returns `-1` when `a < b`, `1` when `a > b`,
 * `0` when they are equal and `null` when either side cannot be parsed.
 */
export function compareVersions(a: string, b: string): number | null {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (left === null || right === null) return null;
  if (left.major !== right.major) return left.major < right.major ? -1 : 1;
  if (left.minor !== right.minor) return left.minor < right.minor ? -1 : 1;
  if (left.patch !== right.patch) return left.patch < right.patch ? -1 : 1;
  return comparePrerelease(left.prerelease, right.prerelease);
}

/**
 * True when `candidate` is strictly newer than `running`. A version that
 * cannot be parsed is never newer, so a malformed tag never produces a false
 * "update available".
 */
export function isNewer({
  candidate,
  running,
}: {
  candidate: string;
  running: string;
}): boolean {
  return compareVersions(candidate, running) === 1;
}
