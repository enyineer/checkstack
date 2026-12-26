import { z } from "zod";
import {
  MCP_WRITE_TOOLS_LABELS,
  MCP_WRITE_TOOLS_LEVEL_SCOPES,
  writeToolsLevelScope,
  writeToolsLevelsUpTo,
  type McpWriteToolsPolicy,
} from "@checkstack/auth-common";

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

/** One selectable write level on the consent screen. */
export interface ConsentWriteLevelOption {
  level: McpWriteToolsPolicy;
  label: string;
  description: string;
}

/**
 * The write levels a user may pick for this connection: every level up to the
 * admin ceiling, weakest first, restricted to the levels whose marker scope the
 * client actually requested (better-auth rejects a granted scope that was not
 * requested, so an unrequested level cannot be granted).
 *
 * `none` needs its own marker too. A client that did not request it can only be
 * offered the stronger levels it did request; the caller defaults the selection
 * to the weakest offered level.
 */
export function consentWriteLevelOptions({
  ceiling,
  requestedScopes,
}: {
  ceiling: McpWriteToolsPolicy;
  requestedScopes: readonly string[];
}): ConsentWriteLevelOption[] {
  return writeToolsLevelsUpTo(ceiling)
    .filter((level) => requestedScopes.includes(writeToolsLevelScope(level)))
    .map((level) => ({
      level,
      label: MCP_WRITE_TOOLS_LABELS[level].label,
      description: MCP_WRITE_TOOLS_LABELS[level].description,
    }));
}

/**
 * The scopes to grant on the consent screen: the requested scopes without any
 * write-level marker, plus the marker for the chosen level when the client
 * requested it. Only originally requested scopes are returned, because
 * better-auth rejects a granted scope the client did not ask for.
 */
export function consentGrantedScopes({
  requestedScopes,
  level,
}: {
  requestedScopes: readonly string[];
  level: McpWriteToolsPolicy;
}): string[] {
  const withoutMarkers = requestedScopes.filter(
    (scope) => !MCP_WRITE_TOOLS_LEVEL_SCOPES.includes(scope),
  );
  const marker = writeToolsLevelScope(level);
  return requestedScopes.includes(marker)
    ? [...withoutMarkers, marker]
    : withoutMarkers;
}

/** The scopes the consent screen shows: the requested ones without the markers. */
export function displayScopes(scopes: readonly string[]): string[] {
  return scopes.filter(
    (scope) => !MCP_WRITE_TOOLS_LEVEL_SCOPES.includes(scope),
  );
}
