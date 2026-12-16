---
"@checkstack/frontend-api": major
"@checkstack/frontend": minor
"@checkstack/ui": minor
"@checkstack/catalog-frontend": patch
---

Home has two bands. The top band (the verdict, "Needs attention") is always shown; the lower band folds each section to one line while Home is red (any Down or Degraded system, or an active incident), hides the sections the user turned off, and ends with a "Customize home" menu. The shell reads the red state, the saved layout and the previous visit from small reporter hooks, so it imports no domain plugin.

`@checkstack/frontend-api` adds `HomeAttentionInsertSlot`, `HomeVerdictWarningSlot`, `useHomeAttention` / `useReportHomeAttention` / `useReportHomeAttentionState`, `useHomeLastVisit` / `useReportHomeLastVisit`, `useHomeLayout` / `useReportHomeLayout`, and an environment name directory (`useReportEnvironmentDirectory`, `useEnvironmentDirectory`; the catalog's environment picker reports it). `HomeSectionMetadata` gains `band`, `title` and `hideable`. `@checkstack/ui` adds `CollapsedSectionRow`, the one-line form of a collapsed section. The catalog fills the new `TriageOwnerAssignSlot` with the "Assign" link of an ownerless row.

BREAKING CHANGES:
- The context of `HomeSectionSlot` changes from `undefined` to `HomeSectionContext` (`{ collapsed: boolean; expand: () => void }`). A filler that declared no props keeps working; a filler that type-checks its props against the slot must accept the new context. Migration: a lower-band section reads `collapsed` and renders ONE `CollapsedSectionRow` (its `title`, a short summary, `onExpand={expand}`) instead of its body, and still renders nothing when it has nothing to say.
- Sections are in the top band by default. Declare `band: "lower"` (with a `title`) to be collapsible and hideable. Home's former top cards for announcements and the welcome tour are now lower-band sections; `HomeTopSlot` remains for cards that must sit under the title (the guest sign-in card).
