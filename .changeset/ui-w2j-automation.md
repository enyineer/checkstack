---
"@checkstack/automation-common": major
"@checkstack/automation-backend": major
"@checkstack/automation-frontend": major
---

Automations say what they do and what went wrong, in plain words:

- A run that went on after a failed step ends as "Finished with errors", never as succeeded, and names the step and the reason. The runs lists show the reason of every failed run.
- The Automations tab of a system also lists runs started by an incident, a problem or another event about that system. Existing runs are matched on upgrade.
- A delay or a wait that is over is no longer shown as waiting in a run that finished.
- "What happened" on a run's page uses names and your local time instead of ids and time codes.
- In the editor each card says in a sentence what it does. A problem shows on the one card that has it, and right away for a saved automation.
- Saving is one bar at the bottom of the editor that links to each problem. The on/off switch, "Run now" and the tabs Edit, Runs and Results are at the top. Who it runs as is no longer hidden under "Advanced".
- "Run now" asks which system it is about and for the other values of the event. The event as JSON is under "Advanced".
- "Artifacts" are called "Results" on every page. The names in YAML and in the API stay the same.

BREAKING CHANGES:

- `AutomationRun` and the runs of `listRunsForSystem` have the required field `failedSteps` and the optional field `problem`.
- `listRuns` with `status: "success"` leaves out runs with a failed step; ask for `finished_with_errors` to get those.
- The payload of `automationHooks.runChanged` has `systemIds`, the systems the run is about.
- `@checkstack/automation-frontend`: `runStatusToKind` is removed. `RunStatusPill` takes `run` instead of `status`.
