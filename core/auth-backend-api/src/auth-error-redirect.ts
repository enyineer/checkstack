/**
 * Utilities for handling authentication error redirects
 * to the frontend error page with proper encoding.
 */

/**
 * Encode an error message for the URL (better-auth uses underscores for
 * spaces).
 *
 * @public A sign-in method that redirects builds its error link with it.
 */
export function encodeAuthError({ message }: { message: string }): string {
  return message.replaceAll(" ", "_");
}

/**
 * The full redirect URL of the error page.
 * `frontendUrl` defaults to the `BASE_URL` env var.
 *
 * @public A sign-in method that redirects builds its error link with it.
 */
export function buildAuthErrorUrl({
  message,
  frontendUrl,
}: {
  /** User-friendly error message. */
  message: string;
  frontendUrl?: string;
}): string {
  const base = frontendUrl || process.env.BASE_URL;
  const encoded = encodeAuthError({ message });
  return `${base}/auth/error?error=${encodeURIComponent(encoded)}`;
}

/** An HTTP redirect response to the auth error page. */
export function redirectToAuthError({
  message,
  frontendUrl,
}: {
  /** User-friendly error message. */
  message: string;
  frontendUrl?: string;
}): Response {
  return Response.redirect(buildAuthErrorUrl({ message, frontendUrl }), 302);
}
