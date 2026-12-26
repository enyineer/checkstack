---
"@checkstack/frontend-api": major
"@checkstack/test-utils-frontend": major
"@checkstack/ai-frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/logstream-common": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-common": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/oncall-frontend": patch
"@checkstack/scripts": patch
"@checkstack/storage-frontend": patch
"@checkstack/telemetry-common": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/tracestream-common": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/triage-frontend": patch
"@checkstack/voice-frontend": patch
---

Reads and writes of the plugin client have Checkstack's own types. The library that keeps the cache is an implementation detail now, so a new major of it does not break a plugin. Caching, retries and invalidation work as before.

BREAKING CHANGES:

- `useGatedQuery` and the other gated reads take `GatedReadOptions` instead of TanStack Query's options: `keepPrevious: true` replaces `placeholderData`, `signalScope: "plugin"` replaces `meta: signalScopeMeta`, a `refetchInterval` function gets the last answer instead of the query object, and `retry` only accepts `false`.
- `useMutation` takes `MutationProcedureOptions` and returns `MutationResult`, without the fields only TanStack Query knows.
- `@checkstack/frontend-api` no longer exports `useQueryClient`, `QueryClient`, `QueryClientProvider`, `AppQueryClient`, `retryRead` and `retryReadOnMount`. Refresh another plugin's reads with `usePluginQueryInvalidation()`, and change a cached answer with `client.<procedure>.useCachedRead(input)`.
- `renderPlugin()` returns `refetchAll()` instead of `queryClient`.
