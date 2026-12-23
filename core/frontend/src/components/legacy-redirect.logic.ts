import { type RedirectRule } from "@checkstack/frontend-api";
import { normalizePattern, withRedirectHash } from "@checkstack/frontend-api/host";

/**
 * One rule per old path shape. A plugin's function redirect and a plain
 * `legacy` rename may name the same old path; `getRedirects()` lists function
 * redirects first, so keeping the first rule per shape lets the query-aware
 * one win (react-router would otherwise pick by declaration order anyway, but
 * duplicate `<Route>` paths are confusing to debug).
 */
export function uniqueRedirectRules({
  rules,
}: {
  rules: readonly RedirectRule[];
}): RedirectRule[] {
  const seen = new Set<string>();
  const unique: RedirectRule[] = [];
  for (const rule of rules) {
    const key = normalizePattern(rule.path);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(rule);
  }
  return unique;
}

/**
 * The URL to replace the current location with: the rule's target (path and
 * query) plus the original hash, which wins over a hash of the target.
 */
export function redirectLocation({
  rule,
  params,
  search,
  hash,
}: {
  rule: RedirectRule;
  params: Record<string, string | undefined>;
  search: string;
  hash: string;
}): string {
  const definedParams: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) definedParams[key] = value;
  }
  const target = rule.to({
    params: definedParams,
    search: new URLSearchParams(search),
  });
  return withRedirectHash({ target, hash });
}
