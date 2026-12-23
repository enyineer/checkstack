/**
 * Utilities for handling authentication error redirects
 * to the frontend error page with proper encoding.
 */
import { z } from "zod";

/**
 * Encode an error message for the URL (better-auth uses underscores for
 * spaces).
 */
export function encodeAuthError({ message }: { message: string }): string {
  return message.replaceAll(" ", "_");
}

/**
 * The full redirect URL of the error page.
 * `frontendUrl` defaults to the `BASE_URL` env var.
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

/**
 * A sign-in that is refused for a reason the person may know. Its message is
 * shown on the error page (see {@link signInErrorMessage}).
 */
export class SignInRefusedError extends Error {
  override readonly name = "SignInRefusedError";
}

/** An answer of Checkstack's own API that says no (4xx), with its reason. */
const RefusedAnswerSchema = z.object({
  code: z.string(),
  status: z.number().min(400).max(499),
  message: z.string().min(1),
});

/**
 * What the person who signs in may read about `error`: the reason of a
 * {@link SignInRefusedError} or of a 4xx answer of Checkstack's API ("Registration
 * is disabled."), otherwise `fallback`. Anything else (a failed connection, a
 * library error) can name internal hosts and settings, so it belongs in the log.
 */
export function signInErrorMessage({
  error,
  fallback,
}: {
  error: unknown;
  fallback: string;
}): string {
  if (error instanceof SignInRefusedError) return error.message;
  const refused = error instanceof Error ? RefusedAnswerSchema.safeParse(error) : undefined;
  return refused?.success ? refused.data.message : fallback;
}
