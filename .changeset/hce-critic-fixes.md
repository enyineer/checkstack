---
"@checkstack/healthcheck-frontend": minor
"@checkstack/healthcheck-common": minor
"@checkstack/auth-frontend": patch
---

Health check editor: fixes from the post-build UX review.

- **What to check** shows only the fields you must fill. Every optional setting of the type and of each check item sits under one **More options** disclosure, grouped by **Check settings** and check item; it names what you changed and opens by itself when a value differs from its default.
- The test panel grades the sample live with the current rules (the shared `@checkstack/common` assertion evaluator, the same subset the rule editor grades), so the verdict, the rule list and the footer's **Last test** line always agree. What the request did is shown apart as **Request completed** or **Request failed**.
- The test panel docks beside the page from 1536px and steps aside while a code editor has focus. Narrower, **Test** in the footer opens a non-modal drawer along the bottom, so a picked value can be seen landing as a rule (**Show rule** jumps to it). The test hint can be dismissed.
- The inline **Test script** panel under a script check item is removed: **Test now** runs scripts with the real context of the system and environment you test as.
- The section index marks the section you are reading (and the last one at the end of the page) and opens a collapsed section before scrolling to it; a `#hc-section-*` deep link does the same.
- Save reads **No changes** (disabled) on an unchanged existing check; the footer summary is shortened at a word and expands to a full list. The summary names the runs a day over environments and locations and what each added or changed system sets for itself.
- Leaving with unsaved changes through an in-app link now asks first, on a new check as soon as a type is picked.
- Resuming a paused check applies without a confirm, and the paused banner offers **Resume**. The breadcrumb shows the check's name.
- Type chips are one tab stop with arrow-key navigation (focus moves, Enter or Space picks), and **More types** is a link outside the radio group. The add-system picker is labelled "Add a system to this check".
- **Change the platform defaults** opens the notification defaults section of the settings page; the retention summary reads "Built-in data retention".

`@checkstack/healthcheck-common`: `describeHealthCheckDraft` accepts an optional `runVolume` (`{ runsPerDay, breakdown }`) and appends the runs a day to the schedule line. The "How often" description no longer names the stored unit (the duration hint carries it).

`@checkstack/auth-frontend`: `ScopedResourcePicker` accepts an `aria-label` for the search field.
