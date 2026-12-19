/**
 * Third-party domain blocklist. An entry is a hostname (`doubleclick.net`) or a
 * wildcard (`*.doubleclick.net`); both match the host itself and every
 * subdomain, case-insensitively. Matching is by whole labels: `evilgoogle.com`
 * is not blocked by `google.com`.
 */

/** Trackers and ad networks commonly blocked in synthetic checks. */
export const TRACKER_BLOCKLIST: readonly string[] = [
  "google-analytics.com",
  "googletagmanager.com",
  "doubleclick.net",
  "googlesyndication.com",
  "facebook.net",
  "connect.facebook.com",
  "hotjar.com",
  "segment.io",
  "segment.com",
  "mixpanel.com",
  "fullstory.com",
  "clarity.ms",
  "newrelic.com",
  "nr-data.net",
  "intercom.io",
  "hubspot.com",
];

/** Normalise a configured entry to a bare lower-case host suffix, or undefined. */
export function normalizeBlockEntry({ entry }: { entry: string }): string | undefined {
  const host = entry
    .trim()
    .toLowerCase()
    .replace(/^\*\./, "")
    .replace(/^https?:\/\//, "")
    .split(/[/?#]/)[0]
    ?.replace(/:\d+$/, "");
  return host && /^[a-z0-9.-]+$/.test(host) && host.includes(".") ? host : undefined;
}

/** Whether `hostname` equals or is a subdomain of a blocked entry. */
export function isBlockedHost({
  hostname,
  blocked,
}: {
  hostname: string;
  blocked: readonly string[];
}): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return blocked.some((entry) => host === entry || host.endsWith(`.${entry}`));
}
