---
"@checkstack/ui": major
"@checkstack/frontend-api": major
"@checkstack/frontend": patch
"@checkstack/tips-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/problems-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/triage-frontend": patch
---

Folding is one feature of `SectionCard`, and a section that folds can always be unfolded and folded again. `SectionCard` gains `collapsible` (with `collapsed`, `defaultCollapsed`, `onCollapsedChange` and `summary`): the title becomes the one toggle button, with a chevron, a real `aria-expanded` and `aria-controls`, and focus stays on it. A folded section is just its header (the summary replaces the meta line). Home keeps the user's fold choices in a map the data never rewrites, so a refetch or a new attention state no longer undoes them, and a section can be folded even while Home is green.

`@checkstack/ui` also adds `useDisclosure` and `Disclosure` (controlled or uncontrolled, always a way back to closed), `ClickableCard` (a named, focusable group; Enter and Space open it; nested controls keep their meaning) and `isOwnControl`. `DataTable`'s `onRowClick` no longer fires from a click on a link, button or field inside the row (nor from a portal'd menu), so rows need no `stopPropagation` wrappers. `PageLayout` gains `createAction` and `EmptyState` / `ListEmptyState` gain `ownsCreateAction`: while an empty state that carries the create call to action is on screen the header copy is hidden, so "Create X" is offered once (`useCreateActionScope` does the same for a section with its own header). The "More options" toggle of forms folds even when a hidden field has an error (it then says "Has errors"). A searchable options field is a combobox (`role="combobox"`, listbox of options), the action card's toggle label and state come from one value, and the triage table reuses the shared `isOwnControl`. The triage queue freezes each row's default expansion at first sight, so a refetch that moves the group count across the limit no longer flips rows nobody touched.

BREAKING CHANGES:
- `@checkstack/ui` no longer exports `CollapsedSectionRow` or `CollapsedSectionRowProps`. Render a `SectionCard` with `collapsible`, `collapsed`, `onCollapsedChange` and `summary` instead; it keeps the same footprint and its title is the toggle.
- `HomeSectionContext` (`@checkstack/frontend-api`) changes from `{ collapsed: boolean; expand: () => void }` to `{ collapsed: boolean; setCollapsed: (collapsed: boolean) => void }`. Pass `collapsed` and `onCollapsedChange={setCollapsed}` to a collapsible `SectionCard`; a section no longer renders a separate collapsed row.
- `HomeGetStartedView` (`@checkstack/tips-frontend`) takes `onCollapsedChange` instead of `onExpand`, and `DashboardAnnouncements` (`@checkstack/announcement-frontend`) takes `onCollapsedChange` instead of `onExpand`.
