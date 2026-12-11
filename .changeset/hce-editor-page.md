---
"@checkstack/healthcheck-frontend": major
---

Replace the tree (IDE) health check editor with a one-page editor on the same routes (`/health-checks/new` and `/health-checks/:configId`, same route ids).

- Sections **What to check** (type chips plus **More types**, a type's starting point with **Undo**, the type's settings with its setup guide, a name that follows the target until edited, check items as cards and **Also check**), **Rules** (one rule editor per check item), **Where it runs** (systems table with a per-system sheet of **Use check default** / **Override** per setting, locations and environments for all systems, schedule with a runs-a-day line), **Alerting** (thresholds, recovery, notifications with a platform defaults link) and **More** (retention, ownership, plugin sections). Sections open by what they hold; collapsed ones show a summary.
- A test panel, docked on wide screens and a drawer below 1536px: **Test as** system / environment / location, `Ctrl`/`Cmd` + `Enter`, the result viewer in pick mode (a picked value becomes a rule), a stale marker and a "sample is a hint" note.
- One **Save** (`Ctrl`/`Cmd` + `S`) writes the check, then every staged system change, then every plugin section, with a result per part and **Retry** that never creates a second check. Save is never disabled for a draft problem: it lists the blockers with jump links. Leaving with unsaved changes asks first. Pause and resume apply now, with a confirm.
- The strategy picker page is folded into the type chips.
- Plugin sections keep their unsaved changes when a section is collapsed or a system's sheet is closed (they stay mounted until Save).
- Deep links: a section hash (`#hc-section-more`) opens and scrolls to that section; the former tree editor's `?node=` links (`anomaly-template:<id>`, `collector:<id>`, `assignment:<systemId>:...`, `systems`, `access`, ...) are rewritten to the matching section, opening the system's sheet for a per-system node.
- A value picked in a check item's script test panel adds a rule to that item, like a Test now pick.
- Bug fixes: failed-run counts above the window size are now a Save blocker instead of a server rejection; the retention editor keeps the hourly tier inside the server's 7 to 90 days (it offered 365).

BREAKING CHANGES:
- `AssignmentIDENodeSlot`, `AssignmentIDEPanelSlot`, `HealthCheckConfigIDENodeSlot`, `HealthCheckConfigIDEPanelSlot` and their `AssignmentIDEContext` / `HealthCheckConfigIDEContext` types are removed. Use `HealthCheckEditorSectionSlot` / `AssignmentSettingsSectionSlot` and save through `registerPart`.
