/**
 * Render a link's raw provenance location as a readable source.
 *
 * A Backstage catalog reports where a link came from as a location string, for
 * example `url:https://github.com/acme/payments/catalog-info.yaml`. Printing
 * that verbatim in the review's "Why" column reads as a URL dump; people read
 * "catalog-info.yaml in acme/payments" and click through to the file. This
 * turns the raw location into that readable text plus the browsable URL.
 */

/** A link's source as the review view shows it. */
export interface LinkSource {
  /** Human text, e.g. "catalog-info.yaml in acme/payments". */
  text: string;
  /** The browsable URL, when the location is a URL. */
  href?: string;
}

/** Hosts whose URL path is `<owner>/<repo>/...`, so the repo can be named. */
const REPO_PATH_HOSTS = new Set([
  "github.com",
  "www.github.com",
  "gitlab.com",
  "www.gitlab.com",
  "gitlab.example.com",
]);

/** Known pseudo-locations that are not a file, mapped to words people read. */
const PSEUDO_LOCATIONS: Record<string, string> = {
  "review:accepted": "accepted in the review",
};

/** The last non-empty path segment of a URL path or a file path. */
function basename({ path }: { path: string }): string {
  const segments = path.split("/").filter((segment) => segment !== "");
  return segments.at(-1) ?? path;
}

/** Describe a parsed URL: `<file> in <repo>` on a known host, else `<file> at <host>`. */
function describeUrl({ url }: { url: URL }): LinkSource {
  const file = basename({ path: url.pathname });
  if (!REPO_PATH_HOSTS.has(url.host)) {
    return { text: file === "" ? url.host : `${file} at ${url.host}`, href: url.toString() };
  }
  const segments = url.pathname.split("/").filter((segment) => segment !== "");
  // GitLab nests a project under groups and marks the file with `/-/`; the
  // repo is everything before it. GitHub uses `<owner>/<repo>/...`.
  const dash = segments.indexOf("-");
  const repo = (dash > 0 ? segments.slice(0, dash) : segments.slice(0, 2)).join("/");
  return {
    text: repo === "" ? file : `${file} in ${repo}`,
    href: url.toString(),
  };
}

/**
 * Turn a raw provenance location into a readable source. A `url:` location is
 * parsed (and its browsable URL returned); a `file:` location names the file in
 * its directory; anything else is passed through unchanged, so an unknown
 * location is never hidden.
 */
export function describeLinkSource({ location }: { location: string }): LinkSource {
  const trimmed = location.trim();
  const pseudo = PSEUDO_LOCATIONS[trimmed];
  if (pseudo !== undefined) return { text: pseudo };

  if (trimmed.startsWith("url:")) {
    try {
      return describeUrl({ url: new URL(trimmed.slice("url:".length)) });
    } catch {
      return { text: trimmed };
    }
  }

  if (trimmed.startsWith("file:")) {
    const filePath = trimmed.slice("file:".length);
    const segments = filePath.split("/").filter((segment) => segment !== "");
    const file = segments.at(-1) ?? filePath;
    const dir = segments.slice(0, -1).join("/");
    return { text: dir === "" ? file : `${file} in ${dir}` };
  }

  return { text: trimmed };
}
