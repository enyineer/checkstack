---
"@checkstack/dashboard-frontend": patch
---

Home sections no longer show an empty header to visitors who may not see their
data. "System health" is hidden without the triage issues rule and "Recent
activity" without the health check status rule (e.g. for anonymous visitors),
and the dashboard grid collapses them. The welcome tip ("add a system in the
Catalog") is shown to signed-in users only.
