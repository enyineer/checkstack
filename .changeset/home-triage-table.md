---
"@checkstack/triage-common": major
"@checkstack/triage-frontend": major
"@checkstack/triage-backend": minor
"@checkstack/ui": minor
"@checkstack/dashboard-frontend": patch
---

Home's "Needs attention" is one scannable table instead of a card per system. Each row shows the status, the system, up to three issue chips ("+N" for the rest, "+N downstream"), how long the problem has been going on and the owning team or who acknowledged it. Click a row or its chevron to expand it in place into the issue list and the Acknowledge, Snooze and Open incident / Open system actions; with one or two systems the rows start expanded, and on phones the rows become compact cards. A summary strip above the table counts the systems as critical, degraded, watch and healthy; click a count to show only that bucket. Triage contributes the list as a Home section (`HomeSectionSlot`, order 0) and kiosk mode still shows the wall.

Plugins can extend the table from the frontend through three new slots in `@checkstack/triage-common`: `TriageSummarySlot` (items in the summary strip, context `{ scope, environmentId }`), `TriageGroupActionsSlot` (buttons in an expanded row, context `{ group }`) and `TriageGroupDetailSlot` (content at the bottom of an expanded row, context `{ group }`). The Critical / Degraded / Watch buckets are shared: `TRIAGE_TONE_BUCKETS`, `countTones` and `countGroupsByTone` in `@checkstack/triage-common`, which the dashboard System health widget now reads too. `@checkstack/ui` exports `tableMinWidth` and `FLEX_COLUMN_MIN` for hand-built tables.

Home preferences keep only the triage scope. A migration drops the `triage_home_preferences.view` column; saved scopes are kept.

BREAKING CHANGES:
- `triage.getHomePreferences` and `triage.setHomePreferences` no longer have a `view` field. `setHomePreferences` now takes `{ scope }` (required). Home stacks its sections, so there is no view to save.
- `HomeViewIdSchema`, `parseHomeView` and `LEGACY_HOME_VIEW_STORAGE_KEY` are removed from `@checkstack/triage-common`. `resolveStoredHomePreferences`, `resolveEffectiveHomePreferences` and `planHomePreferencesImport` no longer take or return a view (`view`, `urlView`, `legacyView`).
- The triage Home extension id is now `triage.home-section` (was `triage.home-view` on the removed `HomeViewSlot`).
