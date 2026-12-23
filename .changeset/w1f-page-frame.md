---
"@checkstack/ui": major
"@checkstack/frontend-api": major
"@checkstack/frontend": patch
---

The page frame is one set of parts with one order: name, status, facts, main button, further buttons, star, "...". New: `NotFound` with `subject` and `backTo`, `PageNotFound`, `PageBleed` (a block that runs to both edges of the page without making it wider), `SettingsLink` (the name of a settings page as a link), `usePageCreateAction` (a tab puts its button into the page header), `moreActions` on `PageLayout`, and `status` with the object's own word. Pages no longer scroll sideways on a phone, long names wrap, and there is no empty row above the title. A phone shows one link back to the parent instead of a shortened breadcrumb.

The freshness text looks only at the data the page uses now. When one part failed it says "Some data could not be loaded" and offers "Try again" instead of "Live". A page whose object is missing shows no star and no freshness.

BREAKING CHANGES:

- `NotFound` takes `subject` and a required `backTo` instead of a free title and text. It replaces the page: render it instead of `PageLayout`, not inside it. Use `PageNotFound` for an unknown address.
- `PageLayout` takes `allowed` only together with `loading`.
- `AccessDenied` takes `pageTitle`, `reason` and `ask`. `describeWhoCanOpen` from `@checkstack/common` gives the texts.
- The slot `core.shell.breadcrumb.actions` is now `core.page.actions` (`PageActionsSlot`), drawn in the title row.
- `SectionCard` and `SectionHeader` take no icon.
- `SettingsPageLayout` has two widths, `form` (default) and `table`.
