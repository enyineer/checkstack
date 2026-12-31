/**
 * Render a link's raw provenance location as a readable source.
 *
 * A Backstage catalog reports where a link came from as a location string, for
 * example `url:https://github.com/acme/payments/catalog-info.yaml`. Printing
 * that verbatim in the review's "Why" column reads as a URL dump; people read
 * "catalog-info.yaml in acme/payments" and click through to the file. This
 * turns the raw location into that readable text plus the browsable URL.
 *
 * The browsable URL reuses the frozen embed link scheme allow-list
 * (`isAllowedWidgetLink`), so a `javascript:`/`data:` location is shown as
 * plain text and never becomes a clickable `href`.
 */
import { isAllowedWidgetLink } from "@checkstack/embed-common";
import { z } from "zod";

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
  "review:accepted": "Accepted suggestion",
  "import:backstage": "Backstage import",
};

/** The last non-empty path segment of a URL path or a file path. */
function basename({ path }: { path: string }): string {
  const segments = path.split("/").filter((segment) => segment !== "");
  return segments.at(-1) ?? path;
}

/** Describe a parsed URL: `<file> in <repo>` on a known host, else `<file> at <host>`. */
function describeUrl({ url }: { url: URL }): LinkSource {
  const file = basename({ path: url.pathname });
  // Only an allow-listed scheme becomes a clickable `href`; a `javascript:` or
  // `data:` location is shown as text, never an anchor (same class the widget
  // allow-list already guards).
  const href = isAllowedWidgetLink({ url: url.toString() }) ? url.toString() : undefined;
  const withHref = (source: LinkSource): LinkSource =>
    href === undefined ? source : { ...source, href };
  if (!REPO_PATH_HOSTS.has(url.host)) {
    return withHref({ text: file === "" ? url.host : `${file} at ${url.host}` });
  }
  const segments = url.pathname.split("/").filter((segment) => segment !== "");
  // GitLab nests a project under groups and marks the file with `/-/`; the
  // repo is everything before it. GitHub uses `<owner>/<repo>/...`.
  const dash = segments.indexOf("-");
  const repo = (dash > 0 ? segments.slice(0, dash) : segments.slice(0, 2)).join("/");
  return withHref({ text: repo === "" ? file : `${file} in ${repo}` });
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

/**
 * Whether a raw provenance location is safe to STORE: a `url:` location must
 * use an allow-listed scheme (`http:`/`https:`/`mailto:`), so a
 * `url:javascript:...` cannot even enter the store. A `file:`/pseudo location
 * carries no scheme and is always accepted.
 */
export function isAllowedLinkLocation({ location }: { location: string }): boolean {
  const trimmed = location.trim();
  if (!trimmed.startsWith("url:")) return true;
  return isAllowedWidgetLink({ url: trimmed.slice("url:".length) });
}

/** A stored link location: a `url:` one is scheme-checked at write time. */
export const linkLocationSchema = z
  .string()
  .min(1)
  .max(2000)
  .refine((location) => isAllowedLinkLocation({ location }), {
    message: "A link location's URL must use an http(s) or mailto scheme.",
  });

/** Whether a link source URL is safe to render as an `href` (the embed allow-list). */
export function isAllowedLinkSourceUrl({ url }: { url: string }): boolean {
  return isAllowedWidgetLink({ url });
}
