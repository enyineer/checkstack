import { z } from "zod";

/**
 * Helpers for the browser leg of the OAuth 2.1 authorization-code flow that
 * Checkstack serves as an Authorization Server (MCP clients).
 *
 * better-auth's OAuth provider redirects the browser to the login page and the
 * consent page with the original `/oauth2/authorize` parameters plus a
 * server-generated signature (`sig`). The pages hand that signed query back as
 * `oauth_query` (done by the `oauthProviderClient()` fetch plugin) so the
 * server can resume the authorization, and then follow the `{ redirect, url }`
 * the server answers with.
 */

/** Whether the page was reached as part of an OAuth authorization request. */
export function hasSignedOAuthQuery(search: string): boolean {
  return new URLSearchParams(search).has("sig");
}

/** The requesting client and scopes, shown on the consent screen. */
export function readOAuthRequestDetails(
  search: string,
): { clientId: string; scopes: string[] } | undefined {
  const params = new URLSearchParams(search);
  const clientId = params.get("client_id");
  if (!clientId) return undefined;
  const scopes = (params.get("scope") ?? "").split(" ").filter(Boolean);
  return { clientId, scopes };
}

const continuationSchema = z.object({
  redirect: z.literal(true),
  url: z.string().min(1),
});

/** The URL to continue to from a better-auth OAuth continuation response. */
export function resolveOAuthRedirect(body: unknown): string | undefined {
  const parsed = continuationSchema.safeParse(body);
  return parsed.success ? parsed.data.url : undefined;
}

const publicClientSchema = z.object({ client_name: z.string().min(1) });

/** `client_name` from better-auth's `/oauth2/public-client` response. */
export function readClientName(body: unknown): string | undefined {
  const parsed = publicClientSchema.safeParse(body);
  return parsed.success ? parsed.data.client_name.trim() || undefined : undefined;
}
