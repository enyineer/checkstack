import { z } from "zod";

/** How a mirror rule's credentials are sent. */
export const MirrorAuthSchemeSchema = z.enum(["basic", "bearer"]);
export type MirrorAuthScheme = z.infer<typeof MirrorAuthSchemeSchema>;

/**
 * The part of a mirror rule the URL rewrite needs. Stored rules
 * (`MirrorRuleSchema`) add the id, label and credentials.
 */
export interface MirrorRuleLike {
  id: string;
  enabled: boolean;
  match: string;
  replaceWith: string;
}

/** One entry of a download plan: a URL to try, and why. */
export interface PlannedCandidate {
  /** The URL that is requested. */
  url: string;
  /** The rule that produced it, or undefined for the original URL. */
  ruleId: string | undefined;
  /** True for the original (upstream) URL. */
  direct: boolean;
}

function parsePrefix({ prefix }: { prefix: string }): URL | undefined {
  try {
    const parsed = new URL(prefix);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
      return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

function trimSlashes({ path }: { path: string }): string {
  let end = path.length;
  while (end > 0 && path[end - 1] === "/") end -= 1;
  return path.slice(0, end);
}

/**
 * Rewrite `url` with ONE rule, or `undefined` when the rule does not match.
 *
 * `match` is a URL PREFIX at a path-segment boundary: scheme, host and port
 * compare case-insensitively and with default ports normalized, the path
 * compares exactly, and `https://h/a` matches `https://h/a` and
 * `https://h/a/b` but NOT `https://h/ab`. The rest of the URL (the part after
 * the prefix, plus the query string) is appended to `replaceWith`.
 */
export function applyMirrorRule({
  url,
  rule,
}: {
  url: string;
  rule: Pick<MirrorRuleLike, "match" | "replaceWith">;
}): string | undefined {
  const target = parsePrefix({ prefix: url });
  const from = parsePrefix({ prefix: rule.match });
  const to = parsePrefix({ prefix: rule.replaceWith });
  if (!target || !from || !to) return undefined;
  if (from.origin !== target.origin) return undefined;
  const fromPath = trimSlashes({ path: from.pathname });
  const targetPath = target.pathname;
  const atBoundary =
    targetPath === fromPath ||
    targetPath.startsWith(`${fromPath}/`) ||
    fromPath === "";
  if (!atBoundary) return undefined;
  const rest = targetPath.slice(fromPath.length);
  const toPath = trimSlashes({ path: to.pathname });
  return `${to.origin}${toPath}${rest}${target.search}`;
}

/**
 * The ordered list of URLs to try for `url`: the FIRST enabled matching rule
 * (rules are ordered, first match wins) gives the mirror URL; the original URL
 * follows only when `allowDirectFallback` is on or no rule matched.
 */
export function planCandidates({
  url,
  rules,
  allowDirectFallback,
}: {
  url: string;
  rules: readonly MirrorRuleLike[];
  allowDirectFallback: boolean;
}): PlannedCandidate[] {
  for (const rule of rules) {
    if (!rule.enabled) continue;
    const rewritten = applyMirrorRule({ url, rule });
    if (rewritten === undefined) continue;
    const mirror: PlannedCandidate = {
      url: rewritten,
      ruleId: rule.id,
      direct: false,
    };
    return allowDirectFallback
      ? [mirror, { url, ruleId: undefined, direct: true }]
      : [mirror];
  }
  return [{ url, ruleId: undefined, direct: true }];
}

/**
 * Whether a header of a request to `to` may carry the credentials meant for
 * `from`: only the same origin. Used to drop credentials on a cross-origin
 * redirect (a mirror redirecting to a CDN must not receive the mirror token).
 */
export function sameOrigin({ a, b }: { a: string; b: string }): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}
