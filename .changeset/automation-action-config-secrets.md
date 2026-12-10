---
"@checkstack/automation-backend": patch
"@checkstack/integration-webhook-backend": patch
---

Security fix: automation action credentials (`secret()` fields such as the **Send webhook** step's bearer token, Basic password and auth header value) now get the same protection as every other secret field.

- A `${{ secrets.NAME }}` reference in such a field is resolved right before the step runs. Before, it was sent literally. A reference that cannot resolve fails the step with a clear error instead of sending the reference text.
- A typed value is no longer stored in plain text in the automation definition. It is moved into the internal secret store on create, update, AI propose/update and GitOps reconcile, and the definition keeps only an opaque marker. Reads (`getAutomation`, `listAutomations`, AI tools) never return the value. Saving without touching the field keeps the stored secret; deleting the automation deletes it.
- Resolved values join the run's mask set, so they are masked from step output, run errors, scope snapshots and artifacts. "Test this step" resolves them for dry runs and real runs and masks them out of the result.
- Existing automations keep working: an idempotent boot backfill moves stored plain-text values into the internal secret store, and a not-yet-migrated value still works at run time.
