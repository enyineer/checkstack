---
title: "Optimistic Updates"
description: "When and how to wire `onMutate` / rollback / settle on a mutation so high-frequency toggles feel instant without lying to the user."
---


By default every oRPC `useMutation()` in this codebase auto-invalidates
its owning plugin's queries on success (see
[Query Invalidation](/checkstack/developer-guide/frontend/query-invalidation/) for the
full story). That's the right default - a single round-trip, no stale
data - but on high-frequency cheap toggles it still costs the user a
visible "click → wait → flip" latency.

Optimistic updates close that gap: the cache is patched immediately so
the UI flips on click, with a rollback wired up in case the server
rejects the mutation.

This page documents the canonical pattern. Today (May 2026) it's
applied to exactly two mutations - `markAsRead` on the Notifications
page and `pauseConfiguration` / `resumeConfiguration` on the
Health Check Config page. Broader rollout is a v1.1 task; the pattern
below is the contract any new use must follow.

## When to use it

Optimistic UI is a good fit when **all** of the following hold:

- The mutation is a cheap toggle on local row/item state
  (mark-as-read, pause/resume, star/unstar, vote up/down).
- The mutation has no server-side side effects beyond the asserted
  state change. A pause toggle that also reshuffles ten unrelated
  rows is not a good candidate.
- Rollback is visually obvious. If a failed flip silently undoes a
  user action two seconds later they'll think the click "didn't
  work" - the rollback only feels right when it's plausibly tied to
  the original click.
- The toggled state is local to a single row, not cross-cutting.
  Cascade effects across multiple cached queries multiply the
  rollback surface and quickly outgrow the four-step pattern.

## When NOT to use it

> [!CAUTION]
> Reach for an optimistic update only when you've ruled out every
> case below. Optimistic UI without rollback (or with the wrong
> rollback) is worse than no optimistic UI - it lies to the user.

- **Creates with server-generated IDs.** You don't know the row's
  id until the server replies, so the placeholder row has no stable
  identity, can't be selected, and gets awkward to reconcile.
- **Irreversible mutations.** `delete`, "send notification now",
  "kick user" - anything where the user reasonably expects a
  confirmation moment. Pretending it already happened robs them of
  the chance to bail.
- **Cascade mutations.** Anything that changes state in multiple
  cached queries at once. The four-step pattern below tracks one
  cached read; cascades need bespoke handling and usually a redesign.
- **Mutations that resolve into a navigation.** The render
  immediately after a successful create/edit usually unmounts the
  caller - there's nothing to optimistically update.

## The canonical four-step cycle

Every optimistic mutation MUST follow these four steps in order:

1. `onMutate` - patch the cached answer of the affected read and return
   how to undo that as the mutation context.
2. `onError` - undo the patch.
3. `onSettled` - invalidate the affected query so the cache
   reconciles with server truth (success and error both).
4. Toast voice - suppress success toasts (the UI already flipped),
   keep error toasts (the rollback alone isn't always enough signal).

The exact snippet, using the project's oRPC `useMutation` wrapper
(see [`core/frontend-api/src/orpc-query.tsx`](https://github.com/enyineer/checkstack/blob/main/core/frontend-api/src/orpc-query.tsx)):

```tsx
import { usePluginClient } from "@checkstack/frontend-api";
import { HealthCheckApi } from "@checkstack/healthcheck-common";

const client = usePluginClient(HealthCheckApi);
const list = client.getConfigurations.useGatedQuery({});
// The cached answer of that read: pass the SAME input.
const cachedList = client.getConfigurations.useCachedRead({});

const pause = client.pauseConfiguration.useMutation({
  // The undo below explains the UI; the toast explains why.
  toast: { fail: "Could not pause the health check" },
  // 1. Patch, and keep how to undo it.
  onMutate: async ({ id }) => ({
    undo: await cachedList.patch((current) => ({
      ...current,
      configurations: current.configurations.map((c) =>
        c.id === id ? { ...c, paused: true } : c,
      ),
    })),
  }),
  // 2. Undo.
  onError: (_error, _variables, context) => context?.undo(),
  // 3. Reconcile with server truth either way.
  onSettled: () => void cachedList.invalidate(),
  // 4. No success toast: the UI flip is the feedback.
});
```

### Step-by-step justification

- **`patch` stops a running refetch first.** A refetch that is in flight
  when the user clicks could otherwise land after the patch and silently
  overwrite it.
- **`patch` is typed by the procedure's output**, so a changed contract is
  a type error here. It does nothing while the read has no answer yet, and
  its undo then does nothing either.
- **Return the undo from `onMutate`.** It is passed to `onError` as the
  third argument. Don't stash it in module state.
- **`onSettled` invalidates regardless of outcome.** On success it
  pulls server truth back into the cache so any field the optimistic
  patch didn't touch (timestamps, derived counts) settles correctly.
  On error it pulls server truth back so the just-restored answer
  doesn't itself go stale.
- **Suppress success toasts.** The user clicked "mark as read" and
  the row faded - that's the feedback. A toast on top is noise.
- **Keep error toasts.** The rollback alone tells the user "the UI
  is back where it was" but not why. `toast: { fail: "..." }`
  is the right shape: set `toast: { fail }` on the mutation (see
  [Plugin UX hooks](/checkstack/developer-guide/frontend/plugin-ux-hooks/)).

## Same input, same cached read

`useCachedRead(input)` addresses the answer of `useGatedQuery` with the same
input, and only that one. When the read uses paging or filter state, pass both
hooks the same variable in the same render:

```tsx
const input = { limit: PAGE_SIZE, offset: page * PAGE_SIZE };
const threads = client.getNotificationThreads.useGatedQuery(input);
const cachedThreads = client.getNotificationThreads.useCachedRead(input);
```

## What auto-invalidation still does

The oRPC `useMutation` wrapper still fires its
plugin-wide invalidation on `onSuccess` - that hasn't changed. The
optimistic write is **additive**: it patches the cache before the
network roundtrip starts, and the auto-invalidation pulls server
truth in after the response. On error, our explicit rollback wins
because `onError` runs before any success path.

If you ever override `onSuccess` on an optimistic mutation, remember
that the wrapper composes your handler with its built-in
invalidation - you don't need to invalidate yourself in `onSuccess`,
only in `onSettled` (so the error path also gets reconciled).

## Anti-patterns

- **Forgetting `onError` rollback.** Optimistic UI without rollback
  is just lying. If the mutation can fail (every mutation can fail),
  rollback is mandatory.
- **Optimistically updating a create / delete.** The pattern only
  works for in-place mutations. For creates, the server-generated
  id is a placeholder hazard; for deletes, the irreversibility is.
- **Spamming success toasts.** The whole point of optimistic UI is
  that the visual change IS the feedback. A toast on top reintroduces
  the latency the pattern was supposed to hide.
- **Stashing the undo in module state.** Always return it from
  `onMutate` as the context, and read it from `onError`'s third argument.
  Module state races between concurrent mutations.
