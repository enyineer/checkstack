/**
 * The callback URL of an OAuth / OIDC sign-in method: what the admin registers
 * at the identity provider. better-auth serves it for a built-in provider and
 * for a plugin-described (generic) one alike, under the strategy id.
 */
export function oauthCallbackUrl({
  baseUrl,
  strategyId,
}: {
  /** The public base URL of the instance (`BASE_URL`). */
  baseUrl: string;
  strategyId: string;
}): string {
  let end = baseUrl.length;
  while (end > 0 && baseUrl[end - 1] === "/") end--;
  return `${baseUrl.slice(0, end)}/api/auth/callback/${encodeURIComponent(strategyId)}`;
}
