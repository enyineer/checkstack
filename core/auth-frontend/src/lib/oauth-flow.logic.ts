import { z } from "zod";
import {
  MCP_WRITE_TOOLS_LABELS,
  isWriteToolsLevelScope,
  writeToolsLevelScope,
  writeToolsLevelScopes,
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
    .filter((level) =>
      writeToolsLevelScopes(level).some((scope) => requestedScopes.includes(scope)),
    )
    .map((level) => ({
      level,
      label: MCP_WRITE_TOOLS_LABELS[level].label,
      description: requestedScopes.includes(writeToolsLevelScope(level))
        ? MCP_WRITE_TOOLS_LABELS[level].description
        : LISTED_ONLY[level],
    }));
}

/**
 * What a level means for an app that asked for it without every rule to change
 * something: it only gets the rules the page lists.
 */
const LISTED_ONLY: Record<McpWriteToolsPolicy, string> = {
  none: MCP_WRITE_TOOLS_LABELS.none.description,
  "non-destructive":
    "It can create and change what the list above names, but never delete or revoke anything.",
  all: "It can create, change and delete what the list above names, and nothing else.",
};

/** The scopes the consent screen shows: the ones it grants without the marker. */
export function displayScopes(scopes: readonly string[]): string[] {
  return scopes.filter(
    (scope) => !isWriteToolsLevelScope(scope),
  );
}

const AUTHORIZE_PATH = "/api/auth/oauth2/authorize";

/**
 * The address that takes an authorization up again after a sign-in that does
 * not carry the signed query itself (a method with its own form, or one that
 * leaves the page). Undefined when the page is not part of an authorization.
 *
 * The signature and its companions belong to the sign-in page, not to the
 * request, and `prompt=login` is dropped because that sign-in just happened.
 */
export function authorizationResumeUrl({
  search,
  baseUrl,
}: {
  search: string;
  baseUrl: string;
}): string | undefined {
  if (!hasSignedOAuthQuery(search)) return undefined;
  const params = new URLSearchParams(search);
  // A copy: deleting while iterating the live list would skip entries.
  const keys = [...params.keys()];
  for (const key of keys) {
    if (key === "sig" || key === "exp" || key.startsWith("ba_")) params.delete(key);
  }
  const prompt = (params.get("prompt") ?? "").split(" ").filter((value) => value !== "" && value !== "login");
  if (prompt.length > 0) params.set("prompt", prompt.join(" "));
  else params.delete("prompt");
  return `${baseUrl}${AUTHORIZE_PATH}?${params.toString()}`;
}

const PENDING_KEY = "checkstack.pending-authorization";
/** How long a sign-in that left the page may take and still be resumed. */
const PENDING_FOR_MS = 10 * 60_000;

const pendingSchema = z.object({ url: z.string(), at: z.number() });

/** Keep the authorization for after a sign-in that leaves the page. */
export function rememberAuthorization({
  url,
  storage,
  now = Date.now(),
}: {
  url: string;
  storage: Pick<Storage, "setItem">;
  now?: number;
}): void {
  storage.setItem(PENDING_KEY, JSON.stringify({ url, at: now }));
}

/** The remembered authorization, once. Undefined when there is none or it is old. */
export function takePendingAuthorization({
  storage,
  baseUrl,
  now = Date.now(),
}: {
  storage: Pick<Storage, "getItem" | "removeItem">;
  baseUrl: string;
  now?: number;
}): string | undefined {
  const stored = storage.getItem(PENDING_KEY);
  if (!stored) return undefined;
  storage.removeItem(PENDING_KEY);
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return undefined;
  }
  const parsed = pendingSchema.safeParse(value);
  if (!parsed.success || now - parsed.data.at > PENDING_FOR_MS) return undefined;
  const { url } = parsed.data;
  return url.startsWith(`${baseUrl}${AUTHORIZE_PATH}?`) ? url : undefined;
}
