---
"@checkstack/anomaly-backend": minor
"@checkstack/anomaly-common": minor
"@checkstack/anomaly-frontend": patch
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-frontend": patch
---

Anomaly detection keeps watching, and follows its settings

- A metric that recovered once is watched again. Before, a new jump or trend of the same value stayed unnoticed.
- A metric that settled at a new level stays quiet at that level, and alerts again when it leaves it.
- "Notify" and "Learn from the last" now take effect, for a check and for a single system. A baseline learns from runs spread over the whole period.
- An exception for a system changes only what it sets. The rest follows the health check, field by field. Overrides keyed by the plain field name (as in the GitOps examples) now apply.
- A check with several items of one type, such as two HTTP requests, learns each item on its own. Before, their values were mixed.
- Turning detection off, unassigning or deleting a check, leaving an environment and removing a check item now end the open anomalies nothing measures anymore.
- When a "Metric anomaly" problem cannot be closed because of a temporary error, Checkstack tries again. Before, it could stay open for good.
- Your mute of a value now also shows as muted, and can be removed, when the check has several items of that type.
- Recovered anomalies are deleted after 30 days, as documented.

After the update, checks with several items of one type learn again for about 24 runs, and a metric that settled at a new level before the update may alert once more.
