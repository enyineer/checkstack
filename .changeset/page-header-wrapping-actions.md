---
"@checkstack/ui": patch
---

`PageHeader` (and so every `PageLayout` page) now lays out cleanly at every
width:

- The title block keeps at least 16rem; when the actions do not fit beside it
  they move to their own line instead of squeezing the title to one word per
  line with the subtitle running under the buttons.
- A toolbar wider than the page wraps its buttons, including a page's own
  `<div className="flex ...">` actions wrapper, so no page has to opt in.
- On phones the title is left-aligned with the breadcrumbs and actions instead
  of centred.
