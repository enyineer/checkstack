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

Pass the read's `scope` when the list comes from a filtered read, so an empty
team-filtered list says "No checks you can see" instead of "No checks yet"
(see [Query error vs empty](#query-error-vs-empty)):

```tsx
<ListEmptyState resource="checks" scope={read.scope} />
```

### The empty-state pattern

Every empty state answers three questions and offers ONE next step:

1. **What is it?** `description`: one sentence on what the thing is ("Teams own systems and decide who can change them.").
2. **Why is it empty?** `title` ("No teams yet") and, when "yet" is not enough, `reason` ("Nothing is set up yet." or "No log lines match these filters."). A fresh instance never reads as healthy: say that nothing is set up, never "No checks failing".
3. **What next?** `actions`: one filled primary button; anything else is secondary or ghost.

It always shows an icon (an inbox by default; `icon={null}` opts out) and is mounted flush in the page. Inside an existing card pass `embedded` so there is no second border. Hide search and filter rows while the list is truly empty, because they filter nothing.

```tsx
<ListEmptyState
  resource="teams"
  description="Teams own systems and decide who can change them."
  reason="Nothing is set up yet. Create a team to give people access."
  ownsCreateAction
  actions={<Button onClick={create}>New team</Button>}
/>
```

### One create action per list page

A list page offers "Create X" ONCE. Put the header action in `PageLayout`'s `createAction` (never in `actions`, which keeps Follow, Configure, Events), and mark the empty state that carries the same call to action with `ownsCreateAction` (`EmptyState`, or `ListEmptyState`). While that empty state is mounted the page hides its header `createAction`; it returns with the first row.

```tsx
<PageLayout
  title="Incidents"
  actions={<FollowButton everything alertType={incidentAlertType} />}
  createAction={canCreate ? <Button onClick={create}>Report incident</Button> : undefined}
>
  <DataTable
    data={incidents}
    columns={columns}
    getRowId={(incident) => incident.id}
    noun={{ singular: "incident", plural: "incidents" }}
    emptyState={
      <EmptyState
        ownsCreateAction
        title="No open incidents"
        actions={canCreate ? <Button onClick={create}>Report incident</Button> : undefined}
      />
    }
  />
</PageLayout>
```

Filters that match nothing are not an empty list: `DataTable` says "No incidents match" by itself and offers to clear what is active ("Clear search", "Clear filters"), and the header keeps its create action. Outside a table, use `NoResultsState`, never `ListEmptyState`, which would say "yet" over a list that has rows. A tab of a page reports its button with `usePageCreateAction(<Button>New team</Button>)`: it appears in the page header and leaves with the tab. `SettingsPageLayout` forwards `createAction` to `PageLayout` too, so settings list pages use the same mechanism. Guard: call `expectNoDuplicateActions(container)` (`@checkstack/test-utils-frontend`) in the page's unit test; the pristine-DB E2E project (`list-actions.empty.spec.ts`) runs the same check on the list routes at 375 and 1440 px. It fails when two controls in one landmark (`main`, `section`, `tr`, `li`, dialog) share an accessible name or an href.

## `QueryErrorState`

The one way to say that something could not be loaded. Give it the error and the thing that failed; never build the sentence yourself.

- The title says what failed: `resource="systems"` reads "Could not load the systems." Bring your own first word when "the" is wrong: `your teams`, `this run`, `what you follow`.
- The text is a plain sentence from `userFacingError` (`@checkstack/common`). A server fault reads "Something went wrong on the server. Try again in a moment.", a lost connection "Checkstack cannot be reached. Trying again...". A sentence the server wrote for people stays, also when it reports the failure of another system with a 502 or 503.
- The raw text is folded away under "Details", for signed-in people only. The app shell opens it with `ErrorDetailsProvider`. The default is closed, so a public page never offers it. A public page that also opens inside the app closes it again with `<ErrorDetailsProvider show={false}>`.
- A refusal (403) is not a failure. It renders "Access denied" with the way back and without "Try again".
- `onRetry` adds "Try again". Pass the failed read's `refetch()`.
- `hint` adds one sentence about what the failure means for the rest of the page: "The status reflects health checks only."
- `title` replaces the whole title, for a public page: "This status page is not available right now." Under a title of your own a lost connection reads only "Trying again...", because the readers of a public page do not know what Checkstack is.

```tsx
import { QueryErrorState } from "@checkstack/ui";

const checks = healthCheckClient.list.useGatedQuery({});

if (checks.state === "error") {
  return (
    <QueryErrorState
      error={checks.error}
      resource="checks"
      onRetry={() => void checks.refetch()}
    />
  );
}
```

## `RefreshFailedNotice`

A read with `keepOnError` stays `ready` when asking again fails, so that a form on the page is not lost (see [query invalidation](/checkstack/developer-guide/frontend/query-invalidation/)). The data may then be out of date, and the page must say so: `RefreshFailedNotice` reads "Could not refresh this incident." with "Try again", and renders nothing while the data is current. `QueryBoundary` shows it by itself; render it only where a page handles the read without one.

```tsx
import { RefreshFailedNotice } from "@checkstack/ui";

<RefreshFailedNotice read={incidentRead} resource="this incident" />
```

## `LoadingSkeleton`

The frame of a page that is loading, by `kind`: `table`, `cards`, `detail` or `form`. `QueryBoundary kind` renders it, so use it directly only where no boundary fits. Every kind says "Still loading..." after three seconds; the line keeps its place, so nothing moves. A loading frame of your own gets the same line from `StillLoading`.

```tsx
import { LoadingSkeleton } from "@checkstack/ui";

<LoadingSkeleton kind="table" />
```

## `Skeleton`

Pulsing placeholder block for loading states (a `bg-skeleton` block).
The `card` variant is an empty card with the real border and background.
When you build a card placeholder yourself, give its box `bg-card`.
Honors `usePerformance().isLowPower`: when reduce motion is on (the user's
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

Every list renders through the shared `DataTable` in `@checkstack/ui`. You
describe the columns by meaning (name, status, facts, actions), and it picks
the layout from its own width: all columns, fewer columns, or cards. It also
owns sorting, search, filters and the "nothing matches" state. See
[Data tables](/checkstack/developer-guide/frontend/data-table/) for the
column contract and full API.

```tsx
import { DataTable, timeColumn, type ListColumns } from "@checkstack/ui";

const columns: ListColumns<Row> = {
  status: { value: (r) => ({ status: r.status, word: STATUS_WORD[r.status] }) },
  name: { text: (r) => r.name, to: (r) => rowHref(r.id) },
  facts: [timeColumn({ id: "lastRun", header: "Last run", value: (r) => r.lastRunAt })],
};

<DataTable
  data={rows}
  columns={columns}
  noun={{ singular: "check", plural: "checks" }}
  getRowId={(r) => r.id}
/>;
```

## Mutation toasts

Report a mutation's outcome with the `toast` option of `useMutation`, not
with hand-written `onSuccess` / `onError` handlers. `ok` is a short sentence with a full stop
(or a function of the result), `fail` is "Could not ..." without one; the failure toast reads
`"{fail}: {error message}"`, truncated to 100 characters.

```tsx
const create = healthCheckClient.create.useMutation({
  toast: { ok: "Health check created.", fail: "Could not create the health check" },
});
```

For a flow that is not one mutation (several awaits, a non-oRPC call) use
`withToast(toast, promise, { ok, fail })`; `toastSuccess` / `toastError` remain
for clipboard feedback.

> [!IMPORTANT]
> There is intentionally **no** toast factory, DSL, or key-based
> template registry. If you need a domain-specific message just pass
> a string. Adding indirection here just spreads copy across files
> and obscures grep-ability.

## Standard query-state pattern

Every list page that drives its data from a single `useGatedQuery` goes
through `QueryBoundary`. Only the skeleton, the resource noun and the list
markup change.

```tsx
import { QueryBoundary } from "@checkstack/ui";

const query = healthCheckClient.list.useGatedQuery({});

return (
  <QueryBoundary
    query={query}
    resource="health checks"
    kind="table"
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

- `kind` brings the loading frame of a page or a big section, by what it
  becomes: `table`, `cards`, `detail` or `form`. After three seconds it says
  "Still loading...". Without `kind` a small section shows one card. Pass
  `loading` only when none of the kinds resembles your layout.
- A page never loads with `LoadingSpinner`; it is for buttons and small panels
  (guard: `scripts/load-errors.guard.test.ts`).
- `empty` takes a node (a custom `ListEmptyState`), a function of the read's
  scope (`({ scope }) => ...`) or a `{ description, actions, icon }` preset.
  The preset words its headline from the scope for you.
- `queries={[other]}` adds further reads the body needs: loading while
  any loads, nothing while any is denied, an error if any fails, and "Try again"
  refetches only the failed ones. `query` supplies the data the body receives.
- A read the caller disabled (`enabled: false`, no data, state `idle`)
  renders the `idle` node, or the `empty` state when none is given - never a
  skeleton forever.
- `denied` (default: nothing) is what a caller who may not call the
  procedure sees. Leave it unset for a section; set it only where a page
  already exists for that caller and should say so.
- Detail pages: `isMissing={(data) => !data.record}` renders `missing`
  (default: the error state) in place of the body.
- A ladder that renders the body while the read is still loading (an
  error-only ladder) is not a boundary: keep `QueryErrorState` there.

## Query error vs empty

A monitoring product must never turn "I could not read it" into "there is
nothing". An empty list rendered for a 403, a network error or a 500 reads as
"No open problems": a false all-clear. Every read therefore returns a
`GatedRead<T>` (from `@checkstack/frontend-api`), a union discriminated on
`state`, and `data` exists only once you narrowed to `ready`:

```ts
type GatedRead<T> = {
  refetch: () => Promise<unknown>;
  isFetching: boolean;
  allowed: boolean;
  accessLoading: boolean;
} & (
  | { state: "denied" } // the caller may not call the procedure: render nothing
  | { state: "loading" } // access verdict or first load pending
  | { state: "idle" } // the caller passed `enabled: false` and has no data
  | { state: "error"; error: Error } // network, 5xx, an unexpected 4xx
  | {
      state: "ready";
      data: T;
      scope: "all" | "visible";
      isPlaceholderData: boolean;
      dataUpdatedAt: number;
    }
);
```

Reading `read.data` before the narrowing does not compile
(`core/frontend-api/src/gated-read.test.ts` proves it). Every component that
shows an empty state distinguishes three outcomes:

| Outcome | State | What to render |
| --- | --- | --- |
| Not allowed | `denied` | Nothing. The section must not show up. |
| Failed to load | `error` | `QueryErrorState` (`compact` for one line), with "Try again". |
| No items | `ready` with empty data | The empty state, worded by `scope`. |

### The `QueryBoundary` ladder

`QueryBoundary` resolves the states in a fixed order: loading, denied (renders
nothing), error (`QueryErrorState` with "Try again"), idle, missing, empty, data.
A failed or denied read never reaches `empty`. Prefer it over a hand-written
ladder.

### Scope: "none" or "none you can see"

A ready read carries a `scope`. It is `visible` when the server filtered the
result to the caller's team grants: the procedure's `instanceAccess` is
`listFilter`, `record` or `parentRecord` and the caller does not hold the rule
globally, or the procedure declares no rule and its access is
handler-enforced (an `accessNote`, so no rule can prove the result complete).
Otherwise it is
`all`. An empty `visible` result means "nothing you can see", never a global
all-clear, so word it that way:

- `emptyStateTitle({ resource: "incidents", scope })` returns
  "No incidents yet" or "No incidents you can see".
- `<ListEmptyState resource="incidents" scope={read.scope} />`.
- `QueryBoundary`'s `empty` preset (and the function form
  `empty={({ scope }) => ...}`) receive the scope for you.

### Hand-written ladders

When a component cannot use `QueryBoundary` (a compact line inside a card, a
badge), switch on `state` yourself. The example below is the whole pattern:

```tsx
import { emptyStateTitle, usePluginClient } from "@checkstack/frontend-api";
import { IncidentApi } from "@checkstack/incident-common";
import { QueryErrorState, Skeleton } from "@checkstack/ui";

export function OpenIncidentsLine({ systemId }: { systemId: string }) {
  const client = usePluginClient(IncidentApi);
  const incidents = client.listIncidents.useGatedQuery({ systemId, limit: 5, offset: 0 });

  switch (incidents.state) {
    case "denied":
    case "idle": {
      return null;
    }
    case "loading": {
      return <Skeleton className="h-4 w-40" />;
    }
    case "error": {
      return (
        <QueryErrorState
          error={incidents.error}
          resource="incidents"
          onRetry={() => void incidents.refetch()}
        />
      );
    }
    case "ready": {
      if (incidents.data.items.length === 0) {
        return <p>{emptyStateTitle({ resource: "open incidents", scope: incidents.scope })}</p>;
      }
      return (
        <ul>
          {incidents.data.items.map((incident) => (
            <li key={incident.id}>{incident.title}</li>
          ))}
        </ul>
      );
    }
  }
}
```

### Helpers

All from `@checkstack/frontend-api`:

- `readyData(read)`: the data when ready, else `undefined`. Use it ONLY for a
  value with a neutral fallback (a form prefill, picker options, a chart
  series). NEVER feed it into an empty state: `readyData(read) ?? []` next to
  an empty state is exactly the false all-clear the
  [no-false-all-clear guard](/checkstack/developer-guide/frontend/ui-guards/)
  rejects.
- `mapRead(read, fn)`: the same read with its ready data mapped.
- `mergeReads({ reads, combine })`: one read from several (loading while any
  loads, denied when any is denied, an error when any failed, `visible` when
  any is).
- `staticRead({ state, data? })`: a read with a fixed state, for stories and
  tests (`staticRead({ state: "error", error: new Error("backend down") })`).

### Cache options

`useGatedQuery(input, options)` takes `GatedReadOptions`: `enabled`,
`staleTime`, `gcTime`, `refetchInterval` (a number, `false`, or a function of
the last answer), `refetchIntervalInBackground`, `keepPrevious`, `retry: false`
and `signalScope`. `enabled` is a boolean, never a function: the read
fires only when it is not `false` AND the caller may call the procedure, and
`refetch()` sends nothing while either says no. The custom reads (`useGatedCustomQuery`,
`useGatedQueries`) take `enabled`, `refetchInterval`, `staleTime` and
`keepPrevious` (show the previous key's data while a new key loads; the read
stays `ready` with `isPlaceholderData`, and an error or a denial is never
hidden behind it). See
[Access gating](/checkstack/developer-guide/frontend/access-gating/#reads-usegatedquery)
for how the verdict is derived.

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

// `cn` form, preferred when there are several class fragments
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

- **Color transitions** (`transition-colors`) - they're cheap and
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

One pair of words for everything Checkstack creates: **New X** opens (the page button, the empty state's button, the title of the dialog or page) and **Create X** saves (the submit button). **Add X** only puts a thing that exists on a list, such as a user in a team or a system in a group, or adds a row to the form in front of you. Two set phrases stay: **Report incident** and **Schedule maintenance**. The submit of an edit says **Save changes**. While a list is empty, its empty state carries the one create button and the header hides its own. `scripts/create-verbs.test.ts` scans every frontend and fails on a `Create ...` label on a plus-icon button, a page header action or a title, and on `Add ...` for a thing Checkstack creates. `DialogFooter` is sticky to the bottom of a scrolling dialog, so the submit is never below the fold.

## Dates

Render dates with `formatDate` / `formatDateTime` from `@checkstack/ui`: they apply the user's time zone and one style ("Dec 11, 2026"). `scripts/shared-date-format.test.ts` fails on a bare `toLocaleString()` / `toLocaleDateString()` in a frontend.

## Toast voice convention

The failure toast is `"{action}: {message}"`; the action is always "Could not
{verb} {thing}", ending **without** a colon, because the `": "` separator is
added for you. Set it on the mutation
(`toast: { fail: "Could not create the secret" }`). For a
flow that is not a single mutation use `withToast`, which applies the same
voice and the same 100-character truncation.

```tsx
import { useToast, withToast } from "@checkstack/ui";

const toast = useToast();

const saved = await withToast(toast, updateConfig(payload), {
  ok: CHANGES_SAVED, // "Changes saved.", from @checkstack/common
  fail: "Could not save the configuration",
});
```

See [Sentences that repeat](/checkstack/developer-guide/frontend/plugin-ux-hooks/#sentences-that-repeat) for the helpers behind these texts.

## Disclosures

Anything that folds and unfolds (a section, a "more options" toggle, an expandable row) uses `useDisclosure` / `Disclosure` from `@checkstack/ui`, or `SectionCard collapsible`. The trigger then reports the real state in `aria-expanded`, points at the panel with `aria-controls`, and every click flips the state exactly once, so there is always a way back to closed.

```tsx
const { open, triggerProps, panelProps } = useDisclosure({ defaultOpen: false });
return (
  <>
    <button {...triggerProps}>More options</button>
    <div {...panelProps}>{open && <Options />}</div>
  </>
);
```

Rules (`bun run check:disclosure` enforces the first three and the clickable-element rule below):

- No literal `aria-expanded={true|false}`.
- `Accordion` takes `mode="optional"` (one section, which can be closed again) or `mode="multiple"`. The default `single` can never be closed.
- Never give an `Accordion` a `key` derived from data: it remounts and reopens folded sections on every refetch. Control it with `value` and `onValueChange`.
- A dropdown that opens a listbox is a combobox (`role="combobox"`, `aria-haspopup`, `aria-controls`), not a disclosure.
- Never put a link inside `<summary>`.
- Test a new disclosure with `disclosureContract({ name, render })` from `@checkstack/test-utils-frontend`: it checks a real `aria-expanded`, one click is one toggle, a way back, focus stays, and the state survives a re-render with new data.

Never make a plain element clickable by itself. A `div`, `span`, `tr` or `li` with `onClick` must be a real `<button>` or link, or declare a control `role` AND a keyboard handler (`onKeyDown`); `bun run check:disclosure` fails otherwise. A justified exception (a stop-propagation wrapper, a pointer shortcut whose keyboard path is another control in the row, a delegated link handler) carries a comment with a reason on the line above the element or inside its tag: `// clickable-ok: <reason>` (in JSX children, `{/* clickable-ok: <reason> */}`). A marker without a reason does not count.

The sidebar's group toggles are disclosures too: every group with children shows a chevron, including the active group, which starts open and can be folded for the current visit (the other groups keep a persisted choice).

A clickable card or table row uses `ClickableCard` (a named, focusable group that opens on Enter and Space; give it an `ariaLabel` that contains the visible title) or `DataTable`'s `onRowClick`; both leave clicks on a nested link, button or field alone through `isOwnControl`, so no `stopPropagation` wrapper is needed.
