---
"@checkstack/triage-common": major
"@checkstack/triage-backend": minor
"@checkstack/triage-frontend": major
---

Home's triage page is rebuilt around a verdict. A verdict bar counts the systems as Down, Degraded, Watch and Up (the words are the same everywhere; "Critical", "Failing" and "Notice" are gone), shows what Home could not check in plain words ("Anomalies are hidden by your role", "Traces couldn't be checked · Retry"), never reads green while coverage is incomplete, and shows a skeleton while loading and "Couldn't check · Retry" on failure instead of zeros. The scope line names the scope, the system count and the environment and says "Updated 8s ago" live.

"Needs attention" is one table: a chip per problem with its human title and environment, "Since" always shown, the owner ("Payments (editor)", or "No owner" with Assign for callers who may manage the system), early signals and "N more Down systems outside My teams" lines, acknowledged rows dimmed at the end and a primary button (open problem, else incident, else system). Keyboard: `j`/`k`, `Enter`, `x`, `a`, `s` and `?` with a help dialog. "For you" is a line of compact chips; "Platform problems" lists up to five problems that belong to no system; "Coverage gaps" is a lower-band section.

Home preferences gain `hiddenSections` and `lastVisitAt`, and `triage.recordHomeVisit` stamps the visit and returns the previous one. Migration `0005` adds the `hidden_sections` and `last_visit_at` columns (existing rows keep their scope; hidden sections default to none). `setHomePreferences` now takes any of `scope` and `hiddenSections` (at least one).

BREAKING CHANGES:
- `TRIAGE_TONE_BUCKETS.error.label` is now "Down" (was "Critical"), and the group state word for a neutral group reads Down / Degraded / Watch.
- `TriageSummaryStrip` is replaced by the verdict bar; `TriageSummarySlot` fillers now render inside it.
- `SetHomePreferencesInput.scope` is optional.
