---
"@checkstack/automation-frontend": minor
---

Add outcomes to the automation editor.

- The Add dialog opens on a new **Outcomes** tab where triggers and conditions are added: outcome triggers grouped by domain and worded as what happens ("System becomes unhealthy"), or their condition labels ("System is in maintenance") where conditions are added. An optional target picked first narrows the list to outcomes that can target it and is carried into the new item. The generic trigger list moved to **Advanced: events**.
- New target picker: chips grouped by dimension (only the dimensions the outcome supports), search through `automation.searchTargetOptions`, an **Exclude...** section, environments shown as **Limit to environments**, a live "Matches 14 systems · 2 hidden" preview through `automation.previewTarget` with problems shown inline, and full keyboard support. Read-only without manage access.
- Outcome triggers read as a sentence ("When [target] -> System becomes unhealthy · Trigger when: Each / First / All") with the outcome's settings and id / filter / dwell / rate under **More options**; their rows summarize in the same sentence form.
- Outcome conditions come from `automation.listOutcomes`, so condition-only outcomes ("System has an open incident") can be added too. They get a target, settings, **Passes if: Any / All** and an optional minimum held time, shown only when the outcome knows since when it holds (a stored value stays visible with a note).
- **First / All** are offered only for outcomes that support them.
- **Check an event** lists an outcome trigger's target, edge and behaviour steps and a per-member table when the backend returns them, and offers **Check as a member**: pick a targeted system and check the event the outcome would see for it (the backend's `member` input).
- Outcome rows name their targets ("group Payments", "3 systems: A, B, +1") from one shared, cached id lookup per dimension for the whole editor (`searchTargetOptions` with `ids`, in chunks of 200).
