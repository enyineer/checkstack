---
title: "Dialogs"
description: "How to use the Dialog primitive from @checkstack/ui, including the size and anchor props and when a dialog should be pinned to the top."
---

`Dialog` from `@checkstack/ui` is the modal primitive for forms and confirmations. `DialogContent` takes a `size` and an `anchor` prop that control its width and where it sits in the viewport.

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
