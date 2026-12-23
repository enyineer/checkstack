---
title: "Plugin UX hooks"
description: "The mutation toast option, useConfirm, useEditorForm, QueryBoundary and defineSystemTab: the building blocks every frontend plugin uses for feedback, confirmation, editors and lists."
---

Four small primitives replace the boilerplate that every frontend plugin used to copy: the toast after a mutation, the delete confirmation, the editor page's load-seed-save lifecycle and the loading/error/empty ladder of a list. A fifth, `defineSystemTab`, declares a tab on the system page. Use them instead of hand-wiring `useState`, `toastError`, `ConfirmationModal` or `useTabState`.

## Mutation toasts

`useMutation` (and `useGatedMutation`) from the oRPC plugin client take a `toast` option. `ok` is shown on success, `fail` on failure. Each is a string or a function. The failure toast reads `"{fail}: {error message}"`, truncated to 100 characters. The mutation still invalidates its plugin's queries first, then shows the toast, then runs your own `onSuccess` / `onError`.

```tsx
const remove = client.deleteSecret.useMutation({
  toast: {
    ok: (_result, { name }) => `Deleted ${name}`,
    fail: "Failed to delete secret",
  },
});
```

Omit `ok` when the UI change is the feedback (an optimistic row flip).

Omit `fail` when the caller reports the failure itself (an inline field error). A flow that is several awaits, or a non-oRPC call, uses `withToast`, which awaits the promise, shows the same `"{fail}: {message}"` toast and resolves `{ ok, value }` or `{ ok: false, error }` without throwing. `suppress` skips the toast for an error you show inline.

```tsx
const created = await withToast(toast, createThenAssign(), {
  ok: "Check created",
  fail: "Could not create the health check",
  suppress: (error) => Boolean(teamCreateErrorMessage(error)),
});
if (created.ok) onClose();
```

`toastError` remains for validation messages that are not the outcome of a promise.

## Confirmations

`useConfirm()` returns the questions a page may ask. Each resolves `true` when the user confirms and `false` on cancel, Escape or an overlay click. One dialog is mounted once by the host app, so a page keeps no `[deleteId, setDeleteId]` state.

Ask only when something is lost or other people notice. For everything else, do it and offer a way back.

| You are about to | Use | Main button |
| --- | --- | --- |
| Delete something | `confirm.confirmDelete({ type, name, loses })` | Red, "Delete team" |
| Do something else with a consequence | `confirm.confirmAction({ action, type?, name, effect })` | Red when something is lost, dark otherwise |
| Leave unsaved edits | `confirm.confirmDiscard()`, or `useUnsavedChangesGuard` for an editor | "Keep editing" |
| Ask anything else | `confirm({ title, description, ... })` | You decide |

The helpers write the texts. You pass facts: the title is always "Verb name?", one sentence says what happens, and the button repeats the verb of the title.

```tsx
import { useConfirm } from "@checkstack/ui";

const { confirmDelete, confirmAction } = useConfirm();

const onDelete = (team: Team) =>
  confirmDelete({
    type: "team",
    name: team.name,
    loses: "Its members lose the access it gives them.",
    run: () => remove.mutateAsync({ id: team.id }),
  });
// Delete Payments?
// Its members lose the access it gives them. This cannot be undone.
// [Cancel] [Delete team]

const onRevoke = (token: { id: string; name: string }) =>
  confirmAction({
    action: "revoke",
    type: "token",
    name: token.name,
    effect: "Scripts that use it stop working at once.",
    run: () => revoke.mutateAsync({ id: token.id }),
  });
```

- `run` does the work inside the dialog: the button shows a spinner and "Deleting...", nothing closes the dialog, and a failure is shown in place so the user can try again. Leave out the mutation's `toast.fail` then, or the error appears twice. Without `run`, do the work after the promise resolves `true`.
- `typeToConfirm: true` makes the user type the name in the dialog, for something that takes a lot with it. Never ask for the name on the page as well.
- `details` adds content below the sentence, such as what still uses the thing.
- `action` is one of a fixed list (`CONFIRM_ACTIONS`): `revoke`, `remove`, `replace`, `disconnect`, `uninstall`, `cleanUp`, `stopStoring`, `signOut`, `takeOffline`, `makeAdministrator`, `alertOnCall`, `resolve`, `complete`, `install`, `update`, `apply`, `publish`, `send`, `move` and `run`. It decides the verb, the running text and the color.

```ts
interface ConfirmDeleteOptions {
  type: string; // "team", in lower case
  name: string;
  loses: string; // one sentence, without "This cannot be undone."
  details?: React.ReactNode;
  typeToConfirm?: boolean;
  run?: () => Promise<unknown>;
}

interface ConfirmActionOptions {
  action: ConfirmActionName;
  type?: string;
  name: string;
  effect: string;
  details?: React.ReactNode;
  typeToConfirm?: boolean;
  run?: () => Promise<unknown>;
}
```

Keep `<ConfirmationModal>` only when the dialog body holds live inputs.

## Editors

`useEditorForm` bundles an editor's data lifecycle: a loader query that cannot serve a stale cache (`gcTime: 0`), one-shot seeding of the form per record, dirty tracking against what was loaded or saved, and a `submit` that re-baselines on success.

```tsx
import { useEditorForm } from "@checkstack/ui";

const editor = useEditorForm({
  useLoader: (options) => client.getConfiguration.useGatedQuery(undefined, options),
  toForm: (loaded) => ({ pluginId: loaded.pluginId, config: loaded.config }),
  initial: { pluginId: "", config: {} },
});
const save = client.updateConfiguration.useMutation({
  toast: { ok: "Configuration saved", fail: "Failed to save configuration" },
});

<Button
  disabled={!editor.dirty || editor.isSubmitting}
  onClick={() => editor.submit((form) => save.mutateAsync(form))}
>
  Save
</Button>;
```

- The loader returns a `GatedRead` (`useGatedQuery`). Only `ready` data seeds the form. A failed read sets `editor.isError`; a denied read sets `editor.isError` and `editor.isDenied`, so the editor shows an error (or a no-access note) instead of opening on its defaults, which a save would write over the stored values.
- `key: (record) => id` re-seeds when another record opens; a background refetch of the same record never wipes edits.
- `key: (record, { dataUpdatedAt }) => ...` may also read `dataUpdatedAt`, so a singleton settings object re-seeds after each save while ignoring unrelated refetches.
- Pass `data` instead of `useLoader` when the record is a prop or a query you already own. Pass `undefined` to hold seeding off until the data is fresh (for example `read.state === "ready" && !read.isFetching ? read.data : undefined`).
- A multi-section form is one `useEditorForm` per section, each with its own `data` and `key`.
- `markSaved()` re-baselines the current form for saves that use a plain `mutate`; `baseline` is the value `dirty` compares against.
- The saving mutation needs no `refetch()`; it already invalidates its plugin's queries (see [Query invalidation](/checkstack/developer-guide/frontend/query-invalidation/)).

## Unsaved changes

`useUnsavedChangesGuard({ dirty, prompt? })` asks before a dirty editor is left. It arms the native `beforeunload` prompt and resolves router blockers through the shared confirm. `confirmDiscard()` is for your own Cancel or close button: it resolves `true` at once when clean, otherwise after the user confirms.

```tsx
const guard = useUnsavedChangesGuard({ dirty: editor.dirty });
const close = async () => {
  if (await guard.confirmDiscard()) onOpenChange(false);
};
```

Override the copy with `prompt: { title, description, confirmLabel, cancelLabel, variant }`. Whatever the words are, "Keep editing" is the filled button with the focus and leaving is outlined in red. The editor must render inside a `ConfirmProvider`.

## Query states

`QueryBoundary` renders the loading, error, empty and data states of one query in the fixed order. See [List and query states](/checkstack/developer-guide/frontend/list-states/#standard-query-state-pattern) for props and the cases that keep a hand-written ladder.

```tsx
<QueryBoundary query={query} resource="systems" loading={<Skeleton className="h-32" />}>
  {(data) => <SystemList systems={data.systems} />}
</QueryBoundary>
```

Extra props: `queries` (more queries gating loading and error), `idle` (a disabled query), `isMissing` and `missing` (a detail page whose record may not exist).

## System tabs

`defineSystemTab` (and `defineSystemTabSection` for a section inside a container tab) declares a tab on the system page from one typed query procedure. The tab's read access is derived from that procedure's access rule, so it cannot drift from the backend. See the "System hub slots" section of [Extension points](/checkstack/developer-guide/frontend/extension-points/).
