---
"@checkstack/slo-frontend": minor
"@checkstack/slo-common": minor
"@checkstack/slo-backend": patch
"@checkstack/ai-backend": patch
---

The SLO editor is a full page instead of a dialog. **New SLO** opens `/slos/new` (`?system=<id>` preselects the system) and **Edit** opens `/slos/<id>/edit`, with new `sloRoutes.routes.create` and `sloRoutes.routes.edit` routes (edit sits under the objective in the breadcrumbs). The page groups the fields in the order you decide them: **What to measure** (system and health check, read-only when editing), **Target** (with the downtime it allows, for example "about 43 minutes"), **Error budget** and, for a new SLO, **Ownership**. Each section collapses to a one-line summary, and one sticky save bar lists what blocks the save with jump links. A new SLO opens its own page after saving, an edit returns to it, and the objective's page gains an **Edit SLO** button. The system hub's **Add SLO**, the command palette's **New SLO** and the tour's create step open the editor; `/slos?action=create` forwards to it. The SLO dialog component is removed. The docs index now covers the SLO editor.
