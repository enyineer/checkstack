---
"@checkstack/healthcheck-frontend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/slo-common": patch
"@checkstack/healthcheck-ssh-backend": patch
"@checkstack/ai-backend": patch
---

A run "passes" everywhere, and a failing scrape target says so first.

- The overview of a system's checks reads "25/25 passed", and a failed run is compared with the "last good run". Both said "healthy", next to a list that calls the same runs "Passed".
- The problem of a scrape target reads "Scrape target failing: checkout-api:9100 (metric stream Checkout API metrics)". Before, "is failing" came last and was cut off in lists.
- The help text of an SLO's period and of the SSH host key read as sentences, without stray backticks.
- The docs index of the AI assistant reflects the changed button name.
- "Runs of" a health check has one way back: the page showed "Back to the health check" below a link with the same target.
