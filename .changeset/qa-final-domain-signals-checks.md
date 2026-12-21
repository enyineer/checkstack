---
"@checkstack/metricstream-frontend": minor
"@checkstack/healthcheck-frontend": minor
"@checkstack/dashboards-frontend": minor
"@checkstack/slo-frontend": minor
"@checkstack/slo-common": minor
---

Final pre-1.0 polish of checks and signals. The metric explorer picks a metric with one search-and-select field instead of a search box plus a select. A deep link to an older health check run now finds the run: it widens the time range if needed and pages to the run so the list scrolls to and highlights it. The run detail sheet on phones no longer opens with a focus ring on the close button. The query editor header wraps on narrow screens, the explore page and legend copy lose template syntax, and the SLO status table uses a shorter "Budget left" column so it fits a phone.
