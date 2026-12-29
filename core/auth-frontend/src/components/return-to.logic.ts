import { AUTH_RETURN_TO_PARAM } from "@checkstack/auth-common";

/**
 * The same-origin path to open after signing in, from the sign-in page's
 * `?returnTo=` (e.g. `/auth/login?returnTo=/dashboards/abc`, the link AI
 * agents hand out so the user signs in and lands on the page they share).
 *
 * Only a plain path on this origin is accepted, so the parameter can never be
 * used as an open redirect: anything else (absolute or protocol-relative URLs,
 * backslash tricks, control characters, the auth pages themselves) falls back
 * to `/`.
 */
export function safeReturnPath({ search }: { search: string }): string {
  const raw = new URLSearchParams(search).get(AUTH_RETURN_TO_PARAM);
  if (!raw) return "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) {
    return "/";
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F\\]/.test(raw)) return "/";
  let url: URL;
  try {
    url = new URL(raw, "http://checkstack.invalid");
  } catch {
    return "/";
  }
  if (url.origin !== "http://checkstack.invalid") return "/";
  // Resolving `.` and `..` can leave a path that starts with `//`, which a
  // browser reads as another site.
  if (url.pathname.startsWith("//")) return "/";
  if (url.pathname.startsWith("/auth/")) return "/";
  return `${url.pathname}${url.search}${url.hash}`;
}
