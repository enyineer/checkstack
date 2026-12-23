/**
 * `@checkstack/frontend-api/host`: what only the app shell and the test tools
 * need. It exposes the query library itself, so it carries no stability promise
 * to plugin authors and no plugin may import it
 * (`scripts/app-query-client.test.ts`). A plugin reads and writes through
 * `usePluginClient`.
 */
export { AppQueryClient, retryRead, retryReadOnMount } from "./app-query-client";
