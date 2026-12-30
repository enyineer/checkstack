---
title: "Dialogs"
description: "How to use Dialog, Sheet, Popover and ShownOnceDialog from @checkstack/ui: size, anchor, footer, focus and values that are shown once."
---

`Dialog` from `@checkstack/ui` is the modal primitive for forms and confirmations. `DialogContent` takes a `size` and an `anchor` prop that control its width and where it sits in the viewport.

## Size

| `size` | Widest | Use for |
| --- | --- | --- |
| `sm` | 24rem | A short question |
| `md` (default) | 32rem | A form with a few fields |
| `lg` | 42rem | A longer form |
| `xl` | 56rem | Two columns, a diff |
| `full` | 90% of the window | A large preview |

A form with several sections, or one a person returns to, is a page: see [Editor pages](/checkstack/developer-guide/frontend/editor-pages/).

## Anchor

By default a dialog is vertically centered (`anchor="center"`). A centered dialog re-centers whenever its height changes. If the content grows after the dialog opens (a picker loading its list, a validation message appearing, a section that shows on selection), the controls under the pointer move between mouse-down and mouse-up, and the click lands on the wrong element or on nothing.

Set `anchor="top"` for such dialogs. The dialog is pinned near the top edge, so it only grows downwards and nothing under the pointer moves.

```tsx
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@checkstack/ui";

export const CreateWallLink = () => (
  <Dialog>
    <DialogTrigger asChild>
      <Button>Create wall link</Button>
    </DialogTrigger>
    <DialogContent anchor="top">
      <DialogHeader>
        <DialogTitle>Create wall link</DialogTitle>
      </DialogHeader>
      {/* Content that may change height while open. */}
    </DialogContent>
  </Dialog>
);
```

| Value | Behavior |
| --- | --- |
| `center` (default) | Vertically centered. Use when the height never changes while open. |
| `top` | Pinned near the top edge. Use when content grows or loads after opening. |

The classes behind each value live in `core/ui/src/components/dialogAnchor.ts`. The `TopAnchored` story under `Components/Overlays/Dialog` in Storybook shows the variant.

> [!TIP]
> Prefer reserving space without an empty gap: render validation messages out of flow (absolutely positioned inside the form's existing spacing) so they add no height when they appear.

## Footer

`DialogFooter` brings the line and the space above the buttons, also inside a `<form>`. Do not add a margin or top padding to it. `DialogCancel` is the Cancel of every dialog; `CancelButton` is the same outlined button where there is no dialog to close.

```tsx
<DialogFooter>
  <DialogCancel />
  <Button type="submit">Save changes</Button>
</DialogFooter>
```

`<DialogContent closeDisabled>` turns the X off while the dialog must stay open, for example while it saves.

## Values that are shown once

A token, a secret or a link that you cannot show again goes into `ShownOnceDialog`. It brings the title "Copy your token now", the warning, the copy button and the one button "I have saved it". Closing it with X, Escape or a click outside asks first while nothing was copied.

```tsx
import { ShownOnceDialog } from "@checkstack/ui";

<ShownOnceDialog
  open={token !== undefined}
  onOpenChange={(open) => {
    if (!open) setToken(undefined);
  }}
  noun="token"
  value={token ?? ""}
  hint="Use it like a password in scripts."
/>;
```

| Prop | Meaning |
| --- | --- |
| `noun` | What it is, in lower case. Used in every text. |
| `value` | The value. Keep it in component state only and drop it when the dialog closes. |
| `hint` | One sentence on where to use it. |
| `details` | Values that belong to it and are not secret: `{ label, value }[]`. |
| `command` | A ready-made command that holds the value: `{ label, code }`. Copying it counts as copying the value. |
| `children` | More content, or a function that gets `markCopied` for a snippet that holds the value. |

`scripts/shown-once.test.ts` fails when a page writes its own warning instead.

## Initial focus of a sheet

A `Sheet` puts the focus on its first field when the sheet begins with one, and on the sheet itself otherwise. It never starts on a button, so one press of Enter cannot run "Delete". Set `autoFocus` on a field to choose it yourself.

## Popovers

`PopoverContent` is padded. Pass `flush` when the content lays out its own rows, such as a menu or a list with a search field. A `p-*` class replaces the default.

```tsx
<PopoverContent flush className="w-56">
  <PeopleList />
</PopoverContent>
```

## Closing when the page changes

An open `Dialog`, `Sheet` or `Popover` closes itself when the app goes to another page, so a link, a `navigate()` call or the browser's Back never changes the page behind it. It closes through `onOpenChange(false)`, so a controlled overlay keeps its state right. You write no `onClick` handler for this. Everything built on these three (the account menu, row menus, the confirm dialog, the mobile drawer) does the same.

| What happens while it is open | The overlay |
| --- | --- |
| The pathname changes | closes |
| A link in it leads to the page already shown | closes |
| Only the query or the hash changes (filters, tabs) | stays |
| A modified click, `target="_blank"`, a download, an external or `#anchor` link | stays |
| A navigation that an unsaved-changes guard holds | stays until the navigation happens |
| It opens because of the navigation (its `open` comes from the new address) | stays |

Focus does not return to the trigger when a navigation closes an overlay, so the new page is not scrolled back to it. Outside a router nothing closes.

Set `closeOnNavigate={false}` only when the overlay's open state is part of the address, such as a sheet for `/runs/:runId` that stays while you move between runs. Mark a single in-overlay link that must keep it open with `data-keeps-overlay`:

```tsx
import { Sheet, SheetContent } from "@checkstack/ui";
import { Link } from "react-router";

export const RunSheet = ({ runId, onClose }: { runId?: string; onClose: () => void }) => (
  <Sheet closeOnNavigate={false} open={!!runId} onOpenChange={(open) => !open && onClose()}>
    <SheetContent>
      <Link to="?view=log" data-keeps-overlay="">
        Show the log
      </Link>
    </SheetContent>
  </Sheet>
);
```

Build every overlay from these components. `scripts/overlay-close-on-navigate.test.ts` fails on another overlay primitive and on a hand-rolled layer.
