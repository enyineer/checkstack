---
"@checkstack/incident-common": minor
"@checkstack/incident-backend": minor
"@checkstack/incident-frontend": minor
"@checkstack/sdk": minor
---

Open incidents from problems and link problems to incidents.

- **Open incident** on a problem page opens the incident editor with a system-level draft ("Payments degraded", or "unavailable" for a critical problem), a severity mapped from the problem (critical to Critical, error and warning to Major, info to Informational) and the problem's system. `createIncident` takes `fromProblemIds`: every problem must be readable by the caller BEFORE anything is written (otherwise FORBIDDEN), then the problems are linked and named only in an INTERNAL update. The public title and updates stay about the systems.
- **Link to incident** on a problem page, and the new `linkProblems` / `unlinkProblem` procedures (operate on the incident, plus read on each problem; AI tools with a dry run and a confirm card).
- The incident page lists its **Linked problems** to readers of each problem, with unlink. Each linked problem's lifecycle (came back, got worse, recovered, still open) is added to the incident timeline as an internal update, once per event (new `incident_updates.source_key` column with a unique index per incident). The incident's status never changes because of a problem.
- Deleting an incident removes its problem links.
- The create editor takes a `preset` (title, severity, systems, problems) instead of `presetSystemIds`; its unsaved-changes baseline is the preset.
