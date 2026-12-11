---
title: "List & Query States"
description: "Shared UI primitives for empty lists, query errors, skeleton loaders, dual desktop/mobile tables, performance-aware classes, and canonical toasts."
---


`@checkstack/ui` ships a small family of primitives that cover the
recurring "loading / empty / error / responsive list" surfaces every
plugin frontend ends up reinventing. Reach for these before rolling
your own - they encode the project's accessibility, performance, and
copy conventions in one place.

All of them are token-driven (opaque surfaces, status tokens, no
gradients or blur), so a screen built from them already follows the
Porcelain look.

## `ListEmptyState`

Thin wrapper around `EmptyState` for list-shaped resources. Supplies a
consistent "No {resource} yet" headline and an `Inbox` default icon so
callers don't have to pick one for every list.

```tsx
import { ListEmptyState, Button } from "@checkstack/ui";
import { Plus } from "lucide-react";

<ListEmptyState
  resource="checks"
  description="Create a health check to start monitoring an endpoint."
  actions={
    <Button>
      <Plus className="h-4 w-4 mr-2" />
      New health check
    </Button>
  }
/>;
```

## `QueryErrorState`

Canonical inline error UI for a failed TanStack Query. Renders an
`error`-variant `Alert` with the message extracted via
`extractErrorMessage` from `@checkstack/common`, plus a Retry button
wired to `onRetry` (use the failing query's `refetch()`).

```tsx
import { QueryErrorState } from "@checkstack/ui";

const { data, error, refetch } = healthCheckClient.list.useQuery();

if (error) {
  return (
    <QueryErrorState
      error={error}
      resource="checks"
      onRetry={() => refetch()}
    />
  );
}
```

## `Skeleton`

Pulsing placeholder block for loading states (a `bg-surface-inset` block).
Honours `usePerformance().isLowPower`: when reduce motion is on (the user's
preference or the OS setting) the pulse animation is dropped and the block is
static.

```tsx
import { Skeleton } from "@checkstack/ui";

<div className="space-y-2">
  <Skeleton className="h-4 w-3/4" />
  <Skeleton className="h-4 w-full" />
  <Skeleton className="h-4 w-5/6" />
</div>;
```

## Tables: use `DataTable`

Every column table renders through the shared `DataTable` in
`@checkstack/ui`. It owns the responsive dual layout (a real `<table>`
on `sm` and up, stacked cards below when you pass `renderMobileCard`),
click-to-sort headers, an optional global search box, and an opaque
`bg-card` surface - so you no longer hand-compose `Table` primitives or
wire a separate mobile branch. See
[Data tables](/checkstack/developer-guide/frontend/data-table/) for the
column contract and full API.

```tsx
import { DataTable, type DataTableColumn } from "@checkstack/ui";

const columns: DataTableColumn<Row>[] = [
  {
    id: "name",
    header: "Name",
    cell: (r) => <span className="font-medium">{r.name}</span>,
    sortValue: (r) => r.name,
    searchValue: (r) => r.name,
  },
  { id: "status", header: "Status", cell: (r) => <Badge>{r.status}</Badge>, sortValue: (r) => r.status },
];

<DataTable data={rows} columns={columns} getRowId={(r) => r.id} />;
```

> [!IMPORTANT]
> Don't add columns to the mobile card that aren't in the table, and
> don't reorder columns between the two. `renderMobileCard` is a
> presentation of the same rows - same data, two layouts. Reuse the
> per-row helpers (badges, action handlers, provenance locks) across
> both branches so business rules can't drift.

## Mutation toasts

Report a mutation's outcome with the `toast` option of `useMutation`, not
with hand-written `onSuccess` / `onError` handlers. `ok` is a verb phrase
(or a function of the result), `fail` is the action; the failure toast reads
`"{fail}: {error message}"`, truncated to 100 characters.

```tsx
const create = healthCheckClient.create.useMutation({
  toast: { ok: "Check created", fail: "Failed to create check" },
});
```

For a flow that is not one mutation (several awaits, a non-oRPC call) use
`withToast(toast, promise, { ok, fail })`; `toastSuccess` / `toastError` remain
for clipboard feedback and validation messages.

> [!IMPORTANT]
> There is intentionally **no** toast factory, DSL, or key-based
> template registry. If you need a domain-specific message just pass
> a string. Adding indirection here just spreads copy across files
> and obscures grep-ability.

## Standard query-state pattern

Every list page that drives its data from a single `useQuery` goes through
`QueryBoundary`: loading, error, empty, data, in that order. Only the
skeleton, the resource noun and the list markup change.

```tsx
import { ListEmptyState, QueryBoundary, Skeleton } from "@checkstack/ui";

const query = healthCheckClient.list.useQuery({});

return (
  <QueryBoundary
    query={query}
    resource="health checks"
    loading={<Skeleton className="h-32 w-full" />}
    empty={{
      description: "Create a check to start monitoring an endpoint.",
    }}
    isEmpty={(data) => data.items.length === 0}
  >
    {(data) => <HealthCheckList configurations={data.items} />}
  </QueryBoundary>
);
```

Notes:

- Skeletons should mimic the final layout. When the data path renders
  a table, render 2-3 placeholder rows that match the column count
  rather than a single generic block - the page should not jump when
  data resolves.
- `empty` takes a node (a custom `ListEmptyState`) or a
  `{ description, actions, icon }` preset.
- `queries={[other]}` adds further queries the body needs: loading while
  any loads, an error if any fails, and Retry refetches only the failed
  ones. `query` supplies the data the body receives.
- A query that is `enabled: false` (`fetchStatus: "idle"`, no data) renders
  the `idle` node, or the `empty` state when none is given - never a
  skeleton forever. Pass `fetchStatus` through from the query result.
- Detail pages: `isMissing={(data) => !data.record}` renders `missing`
  (default: the error state) in place of the body, so `isError || !record`
  is one prop.
- A ladder that renders the body while the query is still loading (an
  error-only ladder) is not a boundary: keep `QueryErrorState` there.

## Respecting reduce motion

Decorative motion should drop to a static state when
`usePerformance().isLowPower` is true. Use the hook directly with an
inline ternary (or `cn` for cleaner composition) - there is no helper
hook, the flag is the API.

```tsx
import { cn, usePerformance } from "@checkstack/ui";

const { isLowPower } = usePerformance();

// Inline ternary form
<Bell
  className={`h-5 w-5 ${isLowPower ? "" : "transition-transform group-hover:scale-110"}`}
/>;

// `cn` form — preferred when there are several class fragments
<div
  className={cn(
    "rounded-lg border bg-card",
    !isLowPower && "transition-all duration-200",
  )}
/>;
```

Apply this to: `animate-*` (except `Skeleton`'s own pulse, which is
already gated), `hover:scale-*`, decorative
`transition-all` / `transition-transform` / `transition-opacity` /
`transition-shadow`, and entry animations like `animate-in fade-in`.

Don't wrap:

- **Colour transitions** (`transition-colors`) - they're cheap and
  don't degrade UX on low-end devices.
- **Functional UX transitions** - Drawer open/close, Dialog enter/exit,
  and other Radix-driven animations are already centrally managed by
  `@checkstack/ui`. Leave them alone.
- **Skeletons** - the `Skeleton` primitive already drops its pulse in
  reduce-motion mode. If you see raw `animate-pulse` on loading placeholders
  it's a candidate for migration to `Skeleton`, not for gating.

Porcelain has no backdrop blur, glow or gradient to fall back from: overlay
scrims are a plain `bg-ink/40` and surfaces are opaque. Do not add a blurred
panel and a "low-power" solid variant; use the solid surface everywhere (see the
[theming rules](/checkstack/developer-guide/frontend/theming/#visual-rules)).

## Create verbs and dialog footers

One verb per create pattern, on the page button and the dialog title: **New X** for things you build (New health check, New automation, New SLO, New role, New team, New token), **Add X** for inventory (Add system, Add group, Add environment, Add user, Add satellite), and the domain verbs **Report incident** and **Schedule maintenance**. **Create** is a submit word only: it may label the dialog's submit button, never the button that opens the flow and never the dialog or page title. The submit of an edit says **Save changes**. While a list is empty, its empty state carries the one create button and the header hides its own. `scripts/create-verbs.test.ts` scans every frontend and fails on a `Create ...` label on a plus-icon button, a page header action or a title. `DialogFooter` is sticky to the bottom of a scrolling dialog, so the submit is never below the fold.

## Dates

Render dates with `formatDate` / `formatDateTime` from `@checkstack/ui`: they apply the user's time zone and one style ("Dec 11, 2026"). `scripts/shared-date-format.test.ts` fails on a bare `toLocaleString()` / `toLocaleDateString()` in a frontend.

## Toast voice convention

The failure toast is `"{action}: {message}"`; the action is a verb phrase
ending **without** a colon, because the `": "` separator is added for you.
Set it on the mutation (`toast: { fail: "Failed to create secret" }`). For a
flow that is not a single mutation use `withToast`, which applies the same
voice and the same 100-character truncation.

```tsx
import { useToast, withToast } from "@checkstack/ui";

const toast = useToast();

const saved = await withToast(toast, updateConfig(payload), {
  ok: "Configuration saved",
  fail: "Failed to save configuration",
});
```

Leave terse one-liners like `toast.error("Title is required")` alone.
