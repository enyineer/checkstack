---
"@checkstack/healthcheck-push-backend": minor
"@checkstack/healthcheck-backend-api": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-frontend": patch
---

Push checks report every missed or failed job.

- A push check is Down after the first failed or missed run, because the next one may be a day away. Set thresholds on the check to wait for more. This changes push checks that use the default thresholds.
- The ping URL is kept while the catalog does not answer and while the check is paused on one system.
- A new start call no longer extends the time of a run that never finished.
- A changed schedule applies to the next expected call at once.
- A call with characters the database cannot store is accepted and cleaned.
- When a failure was stored but its problem could not be opened, the retry opens it.
- Check types can declare their own default thresholds (`defaultStateThresholds`).
