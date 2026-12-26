import { createAuthClient } from "better-auth/react";
import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { getCachedRuntimeConfig } from "@checkstack/frontend-api";
import { prefetchAwareFetch } from "./session-prefetch";

// Cache for lazy-initialized client
/** @perCopy a stateless client; the session lives in the shared SessionContext. */
let cachedClient: ReturnType<typeof createAuthClient> | undefined;
/** @perCopy a stateless client; the session lives in the shared SessionContext. */
let cachedBaseUrl: string | undefined;

/**
 * Lazy-initialized auth client for imperative (non-hook) APIs like
 * `getAuthClientLazy().listAccounts()` or `getAuthClientLazy().signOut()`.
 *
 * Uses the cached runtime config from RuntimeConfigProvider.
 *
 * IMPORTANT: Do NOT call `.useSession()` on this client from components.
 * Use `authApi.useSession()` (via `useApi(authApiRef)`) instead — it reads
 * from the shared SessionProvider context and does not trigger extra fetches.
 *
 * Note: This should only be called AFTER RuntimeConfigProvider has loaded.
 * Components rendered inside the provider tree are guaranteed to have config available.
 */
export function getAuthClientLazy(): ReturnType<typeof createAuthClient> {
  const config = getCachedRuntimeConfig();
  const baseUrl = config?.baseUrl ?? "http://localhost:3000";

  // Recreate client if baseUrl changed or not yet created
  if (!cachedClient || cachedBaseUrl !== baseUrl) {
    cachedBaseUrl = baseUrl;
    cachedClient = createAuthClient({
      baseURL: baseUrl,
      basePath: "/api/auth",
      // The first `get-session` reuses the request the HTML started at parse
      // time (see session-prefetch.ts), so it is not queued behind the plugin
      // module burst. Every other request is a plain fetch.
      fetchOptions: { customFetchImpl: prefetchAwareFetch() },
      // While the page carries a signed OAuth authorization query (login or
      // consent step of an MCP client's OAuth flow), attach it as
      // `oauth_query` to POSTs so the server resumes that authorization. A
      // no-op on every other page.
      plugins: [oauthProviderClient()],
    });
  }

  return cachedClient;
}

