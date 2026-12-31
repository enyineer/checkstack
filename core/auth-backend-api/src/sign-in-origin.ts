/**
 * True when a page of another website (or of another subdomain) sent this
 * sign-in request. An HTTP handler that signs a person in with what a form of
 * the login page posts refuses such a request before it reads the body:
 * nobody else may choose the account a browser is signed in to.
 *
 * A request without browser headers (a script) is not foreign. `baseUrl`
 * defaults to the `BASE_URL` env var. Not for a callback an identity provider
 * posts to (SAML, OAuth): that one comes from another site by design.
 */
export function isForeignSignInRequest({
  request,
  baseUrl = process.env.BASE_URL,
}: {
  request: Request;
  baseUrl?: string;
}): boolean {
  const { headers } = request;
  const site = headers.get("sec-fetch-site");
  // Also behind a development proxy, which has another host than the backend.
  if (site === "same-origin") return false;

  const origin = headers.get("origin");
  if (origin === null) return site === "cross-site" || site === "same-site";

  // "null" is the origin of a page that hides its own.
  if (!URL.canParse(origin)) return true;
  const { host, origin: normalized } = new URL(origin);
  if (host === (headers.get("host") ?? new URL(request.url).host)) return false;
  return !baseUrl || !URL.canParse(baseUrl) || new URL(baseUrl).origin !== normalized;
}
