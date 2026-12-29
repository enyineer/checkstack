---
title: "Query Invalidation"
description: "How mutations, cross-plugin updates, and one-shot editor forms should interact with the cached reads of a plugin client."
---


Frontend data fetching in Checkstack runs on oRPC procedure proxies (per
plugin client, e.g. `healthCheckClient`, `catalogClient`) with a shared
cache behind them. The library that keeps the cache is an implementation
detail: every option and result a plugin sees is Checkstack's own type
(`GatedReadOptions`, `MutationProcedureOptions`, `MutationResult`). The app
configures the cache once in
[`core/frontend/src/App.tsx`](https://github.com/enyineer/checkstack/blob/main/core/frontend/src/App.tsx)
with `staleTime: 30s` and `gcTime: 5min` - i.e. results are served
stale-while-revalidate and cached past unmount.

To keep views fresh without each call site reinventing the wheel, follow
the four pillars below.

## Failed reads and trying again

The app holds the one retry policy, so a plugin sets none of its own (`retry: false` is only for a read whose failure is an expected answer):

- A 4xx is final. A server fault is asked once more, a request without an answer twice, with growing waits. Then the page says what is wrong.
- A component that mounts on a read that already failed asks again only after a wait that doubles with every failure (5 seconds up to a minute). A page that takes a section away and puts it back while its data fails therefore does not repeat the request.
- When the server was not reached, the app asks one small request from time to time and loads the failed reads on screen once it answers. A read that failed for another reason waits for "Try again".

## Pillar 1 - Within-plugin mutations: do nothing

Every `useMutation()` produced by an oRPC plugin client already invalidates the
whole plugin on success (see
[`core/frontend-api/src/orpc-query.tsx`](https://github.com/enyineer/checkstack/blob/main/core/frontend-api/src/orpc-query.tsx)).
That marks **every** query for that plugin stale and triggers a refetch
for any active observer.

This also holds while a read is still on its first load. The answer
that arrives may be older than the change, so the app shows it and asks once
more.

> [!NOTE]
> Do **not** add `refetch()` or `usePluginQueryInvalidation()` calls in `onSuccess` for queries owned by the same plugin as the
> mutation. They're redundant and they obscure which calls are actually
> load-bearing.

Toasts follow the same rule: set `toast: { ok?, fail }` on the mutation
instead of calling `toast.success` / `toastError` by hand (see
[Plugin UX hooks](/checkstack/developer-guide/frontend/plugin-ux-hooks/)).

## Pillar 2 - Cross-plugin mutations: invalidate explicitly

The auto-invalidator only knows about the **owning** plugin. If a
mutation in plugin A changes data that plugin B displays, you must
invalidate B yourself:

```ts
import { usePluginClient, usePluginQueryInvalidation } from "@checkstack/frontend-api";
import { IncidentApi } from "@checkstack/incident-common";
import { ProblemsApi } from "@checkstack/problems-common";

const refreshPlugin = usePluginQueryInvalidation();
const incidentClient = usePluginClient(IncidentApi);

const link = incidentClient.linkProblems.useMutation({
  toast: { fail: "Could not link the problem" },
  onSuccess: () => {
    // The problem list and the problem page show the link.
    void refreshPlugin(ProblemsApi);
  },
});
```

This mirrors the realtime `ForeignSignalsSlot` mechanism used by
`SignalAutoInvalidator` - declare the dependency at the call site.

> [!TIP]
> It refreshes the **whole plugin**, never a single procedure. That costs nothing extra (background refetches are
> cheap, and unmounted queries are just marked stale) and avoids
> brittle assumptions about which view the user happens to be on.

## Pillar 3 - One-shot editors: opt out of stale-while-revalidate

Editors that seed local form state from a query exactly once (e.g. via
`useInitOnceForKey`) are vulnerable to a subtle race:

1. Mutation succeeds → cache is marked stale (Pillar 1).
2. User navigates away. Editor unmounts; cache survives `gcTime`.
3. User reopens the same entity.
4. Query mounts → serves cached **stale** value synchronously while
   refetching in the background.
5. `useInitOnceForKey` fires on render 1 with the stale value, then
   refuses to re-init when the fresh value arrives - keys haven't
   changed.

Result: the form is seeded from pre-mutation data. Symptom: deleted
items reappear, edits look reverted, etc. A hard refresh "fixes" it by
dropping the cache entirely.

**Rule:** do not hand-wire this. `useEditorForm` from `@checkstack/ui`
hands your loader query `{ gcTime: 0, keepOnError: true }`, seeds the form once per record
and tracks dirty state:

```ts
const editor = useEditorForm({
  useLoader: (options) =>
    healthCheckClient.getConfiguration.useGatedQuery(
      { id: configId ?? "" },
      // `gcTime: 0`: the cached entry is dropped as soon as the editor
      // unmounts, so a remount never serves a stale value.
      // `keepOnError`: a failed refresh does not take the form off the page.
      { ...options, enabled: isEditMode },
    ),
  key: (config) => config.id,
  toForm: (config) => ({ name: config.name }),
  initial: { name: "" },
});
```

`gcTime: 0` drops the cached entry as soon as the query has no
observers (i.e. on unmount), so the next mount has no stale value to
serve - the loader shows its loading state and the form is seeded once
with fresh data. The loader returns a `GatedRead`: only `ready` data seeds
the form, and a failed or denied read sets `editor.isError` (a denied one
also `editor.isDenied`), so an editor never opens on its defaults as if
nothing were stored.

`keepOnError: true` keeps the read `ready` with the last answer when a later
refresh fails (a signal or a poll while the server restarts). Without it the
page swaps the form for an error state and what the user typed is lost. The
first load still reports its failure, and so does an object that was deleted or
that the user may no longer see. Use it only on a read whose page holds a form.

When such a page also shows a current state (an incident with an update form),
it must say that the state may be out of date. The kept failure is in
`refreshError` of the ready read. `QueryBoundary` shows it above its content; a
page that handles the read itself renders the notice:

```tsx
<RefreshFailedNotice read={incidentRead} resource="this incident" />
```

Only reach for a hand-wired
`useGatedQuery(..., { gcTime: 0, keepOnError: true })` + `useInitOnceForKey({ value, key, onInit })`
(from `@checkstack/ui`) when an editor does
not fit the hook (see
[Plugin UX hooks](/checkstack/developer-guide/frontend/plugin-ux-hooks/)).

## Pillar 4 - Realtime signals: scope to a resource when a signal is high-frequency

Pillars 1 to 3 cover mutation-driven invalidation. Realtime signals are a
second invalidation source:
[`SignalAutoInvalidator`](https://github.com/enyineer/checkstack/blob/main/core/frontend/src/components/SignalAutoInvalidator.tsx)
subscribes to every incoming signal and, by default, invalidates the whole
owning plugin's cache - the realtime analogue of Pillar 1.
For most signals that is exactly right and needs no wiring.

It becomes a problem when a signal is BOTH high-frequency AND per-resource. A
log stream broadcasts an activity signal every couple of seconds per active
stream; with blanket invalidation, a user watching stream A's detail page
refetches every logstream query - including the list page's heavy grouped
summaries - each time ANY stream ingests. The cache refetches active queries on
invalidation regardless of `staleTime`, so a larger `staleTime` does not help.

### Scope the signal to one resource

Every signal declares its `scope`: `"plugin"`, or a `resourceKey` extractor. When
the extractor yields an id from the payload, the auto-invalidator narrows
invalidation from the whole plugin to only the queries that concern that
resource.

```ts
export const LOGSTREAM_ACTIVITY = createSignal({
  plugin: pluginMetadata,
  id: "activity",
  payloadSchema: z.object({ streamId: z.string(), linesDelta: z.number() }),
  // Scope invalidation to the ingesting stream.
  scope: { resourceKey: (payload) => payload.streamId },
});
```

Use `scope: "plugin"` for the whole-plugin refresh. The backend runs the
extractor and sends the key with the signal, so the frontend needs no wiring.

### How a query is matched

For a signal scoped to a resource, a query of your plugin is refreshed when its
key contains that id, or when its key contains no UUID at all (a list or a
summary). Only a list that is filtered by some other id needs help: pass
`signalScope: "plugin"`.

```ts
// Filtered by system, but it must refresh on ANY stream's activity.
const statuses = client.listLinkedStreamStatuses.useGatedQuery(
  { systemIds: [systemId] },
  { signalScope: "plugin" },
);
```

Do not set it on a detail query. Its input already holds its own id, and with
the option it would load again on every other resource's signal.

### Coalescing is per resource

Invalidations are coalesced through a 300ms trailing debounce that waits two
seconds at most, so a stream of signals that never pauses still refreshes the
page. A signal never cancels a refetch that is still running: its answer is shown
and the read is asked once more, so a slow read also keeps up. The coalesce bucket is keyed on `pluginId` + `resourceId`. A burst for stream A
and a burst for stream B stay in independent buckets - they neither collapse
into each other nor degrade into a blanket invalidation.

### Foreign signals stay blanket

The cross-plugin `ForeignSignalsSlot` opt-in (Pillar 2's realtime analogue) is
always blanket: a foreign subscriber opts into a plugin's reactivity wholesale
and its own queries are not keyed on the originating plugin's resource ids.
Resource scoping applies only to the signal's OWNING plugin.

## One request per read on a page load

A plugin client's `useGatedQuery` sends each read once per page load. Its query function cannot be aborted, so a read that is in flight when its component remounts (the app remounts once when the auth plugin replaces the access placeholder, and StrictMode mounts twice in development) finishes into the cache instead of being canceled and sent again. For a read that is not one procedure call (several calls merged, a client-side join), use `useGatedCustomQuery` from `@checkstack/frontend-api` with a key under your plugin id rather than an effect, which runs again on every remount. `reads` is the contract procedure the query function calls, so the read stays gated:

```ts
const client = usePluginClient(AuthApi);
const names = useGatedCustomQuery({
  reads: client.pickResources.procedure,
  gateInput: { resourceType, action: "read" },
  queryKey: [["auth"], "resourceNames", resourceType, ids],
  enabled: ids.length > 0,
  queryFn: () =>
    client.pickResources.call({ resourceType, action: "read", limit: 1, selectedIds: ids }),
});
```

`core/e2e/tests/request-count.spec.ts` loads the main pages with the signal socket held closed and fails when any request is sent twice.
