---
"@checkstack/ui": patch
---

`ConfirmationModal` (and `useConfirm`) render a rich `message` / `description` in a `<div>` instead of the dialog's `<p>`, so paragraphs, lists and checkboxes in it are valid HTML and React no longer warns about nesting. A plain-text message still renders as a paragraph.
