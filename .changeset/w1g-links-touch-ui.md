---
"@checkstack/ui": major
---

Links, touch size and the small parts of the UI kit.

- Links look like links without hovering: `linkClass` is blue and always underlined, and `Button variant="link"` and `Markdown` use it.
- Controls give a finger at least 44 by 44 px where the pointer is a finger. The desktop layout does not change. New: `touchTarget`, `touchTargetHeight`, `touchHitArea`.
- New `DeleteIconButton`, `trailingIcon` on `Chip` and `visibilityLabel`.
- `Toggle` has the same colors in both themes, without green.
- `Tabs` shows its scroll arrows when a label or count grows later.
- A running step has its own mark in `StepBadge`.
- A destructive `IconButton` is red. It was gray.
- The code editor uses the app's colors in both themes, and its Expand button no longer covers code.
- The history of a status update shows words for the status and the audience.
- Long words wrap at a space where they can (`[overflow-wrap:anywhere]` in place of `break-all`).

BREAKING CHANGES:
- `StatusPill` is removed. Use `<StatusBadge status={status} size="sm" label="..." />`.
- `StatusUpdateTimeline` requires `renderStatusBadge`.
