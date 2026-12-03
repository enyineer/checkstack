---
"@checkstack/integration-jira-backend": minor
"@checkstack/automation-backend": minor
"@checkstack/automation-common": minor
"@checkstack/automation-frontend": patch
---

Add Jira issue-lifecycle automation triggers.

`integration-jira-backend` now watches Jira projects referenced by enabled automations. `issue_lifecycle` is one trigger for an issue's whole lifecycle: you configure the filter once, and the run gets `trigger.payload.lifecycle` (`opened` / `updated` / `closed`). It also fires six fine-grained triggers: `issue_created`, `issue_matched` (an issue starts matching the filter, e.g. a label was added), `issue_updated` (a change on an issue that matched before and still matches), `issue_unmatched` (it stops matching: a label was removed, it was closed with "exclude Done", it moved to another project, or it was deleted), `issue_status_changed` and `issue_deleted`. Started matching / updated / stopped matching never fire for the same change. Each trigger filters by connection, project and optional components and labels ("Stichwörter"). Its context key is per issue, so one automation can open an incident when an issue starts matching and resolve that same incident when the issue stops matching.

Changes are detected by a cluster-wide recurring poll (every 60s) that uses timezone-safe relative JQL and diffs against a new `jira_issue_snapshots` table (with a per-watch `jira_poll_cursors` cursor). It needs no Jira-side webhook and works when Jira cannot reach Checkstack. The first watch of a project baselines existing issues silently. Deletions are detected by a sweep that re-fetches known issues by id every 10 minutes (Cloud `issue/bulkfetch`, Data Center `/search` with `validateQuery: warn`); a moved issue is diffed by the same sweep. A ready-made "Mirror Jira issues as incidents" automation template (one `issue_lifecycle` trigger, step `open_incident`) opens, updates and resolves one incident per matching issue. Trigger config fields have friendly titles ("Jira connection", "Project", "Components", "Labels", ...). A new component picker resolver (`componentOptions`) and a paged sync search were added to the Jira client.

State and scale: the cursor and snapshots live in the plugin's own Postgres tables (identical on every pod). The poll runs as one recurring queue job, with a per-watch advisory lock against overlapping ticks. The watch set is read from the shared `automations` table on every tick.

Platform additions (non-breaking):

- `automationTriggerConfigsRef` (automation-backend): a read-only service listing the trigger declarations of enabled automations by event id. Lets a polling trigger derive what to watch.
- Triggers can declare `connectionProviderId` (like actions). It is exposed on `TriggerInfo`, and the automation editor now resolves `x-options-resolver` dropdowns in trigger config forms through the provider's connection bridge.
