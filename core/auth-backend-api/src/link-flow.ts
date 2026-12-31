import {
  authRoutes,
  LINK_FLOW_COOKIE,
  LINK_FLOW_TTL_MS,
  LINK_REQUEST_PENDING_CODE,
} from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";

/** `Set-Cookie` value carrying the link-flow token (HttpOnly, auth API only). */
export function linkFlowCookieHeader({
  token,
  secure,
  maxAgeSeconds = Math.floor(LINK_FLOW_TTL_MS / 1000),
}: {
  token: string;
  secure: boolean;
  maxAgeSeconds?: number;
}): string {
  return [
    `${LINK_FLOW_COOKIE}=${token}`,
    "Path=/api/auth",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

/** `Set-Cookie` value that removes the link-flow cookie. */
export function clearLinkFlowCookieHeader({
  secure,
}: {
  secure: boolean;
}): string {
  return linkFlowCookieHeader({ token: "", secure, maxAgeSeconds: 0 });
}

/** The link-flow token from a `Cookie` request header, if present. */
export function readLinkFlowToken({
  cookieHeader,
}: {
  cookieHeader: string | null | undefined;
}): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== LINK_FLOW_COOKIE) continue;
    const value = part.slice(eq + 1).trim();
    // Tokens are base64url; anything else is not ours.
    if (/^[\w-]{20,200}$/.test(value)) return value;
  }
  return undefined;
}

/** Whether cookies must carry `Secure` (the instance is served over https). */
export function isSecureBaseUrl({
  baseUrl,
}: {
  baseUrl: string | undefined;
}): boolean {
  return (baseUrl ?? "").toLowerCase().startsWith("https://");
}

/** Where the browser of a pending sign-in lands (the waiting page). */
export function linkPendingLocation({
  baseUrl,
}: {
  baseUrl: string | undefined;
}): string {
  const params = new URLSearchParams({ error: LINK_REQUEST_PENDING_CODE });
  return `${baseUrl ?? ""}${resolveRoute(authRoutes.routes.error)}?${params}`;
}

/**
 * The response an external sign-in strategy (SAML, LDAP, custom) answers with
 * when `upsertExternalUser` returns `link-pending`: redirect to the waiting
 * page and hand the browser its link-flow cookie. Never log the token.
 */
export function linkPendingResponse({
  linkFlowToken,
  baseUrl = process.env.BASE_URL,
}: {
  linkFlowToken: string;
  baseUrl?: string;
}): Response {
  const headers = new Headers({ Location: linkPendingLocation({ baseUrl }) });
  headers.append(
    "Set-Cookie",
    linkFlowCookieHeader({
      token: linkFlowToken,
      secure: isSecureBaseUrl({ baseUrl }),
    }),
  );
  return new Response(undefined, { status: 302, headers });
}
