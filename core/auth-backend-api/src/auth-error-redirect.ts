import {
  authRoutes,
  SIGN_IN_MESSAGE_CODE,
  signInMessageCookie,
} from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import { z } from "zod";
import { isSecureBaseUrl } from "./link-flow";

/**
 * Send the browser to the sign-in error page, which shows `message` once. The
 * address says only that there is a message; the message itself is in a cookie
 * for one minute, so nobody can write a link that shows their own words.
 * `frontendUrl` defaults to the `BASE_URL` env var.
 */
export function redirectToAuthError({
  message,
  frontendUrl = process.env.BASE_URL,
}: {
  /** A sentence for the person who signs in. The browser can read it. */
  message: string;
  frontendUrl?: string;
}): Response {
  const params = new URLSearchParams({ error: SIGN_IN_MESSAGE_CODE });
  return new Response(undefined, {
    status: 302,
    headers: {
      Location: `${frontendUrl ?? ""}${resolveRoute(authRoutes.routes.error)}?${params}`,
      "Set-Cookie": signInMessageCookie({
        message,
        secure: isSecureBaseUrl({ baseUrl: frontendUrl }),
      }),
    },
  });
}

/** An answer of Checkstack's own API that says no (4xx), with its reason. */
const RefusedAnswerSchema = z.object({
  code: z.string(),
  status: z.number().min(400).max(499),
  message: z.string().min(1),
});

/**
 * What the person who signs in may read about `error`: the reason of a
 * 4xx answer of Checkstack's API ("Registration is disabled."), otherwise `fallback`. Anything else (a failed connection, a
 * library error) can name internal hosts and settings, so it belongs in the log.
 */
export function signInErrorMessage({
  error,
  fallback,
}: {
  error: unknown;
  fallback: string;
}): string {
  const refused = RefusedAnswerSchema.safeParse(error);
  return refused.success ? refused.data.message : fallback;
}
