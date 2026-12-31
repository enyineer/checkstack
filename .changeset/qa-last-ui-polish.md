---
"@checkstack/problems-frontend": minor
"@checkstack/slo-frontend": minor
"@checkstack/slo-common": minor
"@checkstack/healthcheck-frontend": minor
"@checkstack/catalog-frontend": minor
"@checkstack/status-page-frontend": minor
"@checkstack/ui": minor
"@checkstack/embed-common": minor
"@checkstack/satellite-frontend": minor
"@checkstack/gitops-frontend": minor
"@checkstack/tracestream-frontend": minor
"@checkstack/logstream-frontend": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/pluginmanager-frontend": minor
"@checkstack/triage-frontend": minor
"@checkstack/frontend-api": minor
---

Last pre-1.0 QA pass of the interface. The problems list gets system and kind filters kept in the URL and a total count. The Home reliability list says how fast the error budget burns in words ("2.7x too fast"). The system Checks tab groups the environment rows under each check and labels the last run. The status page builder no longer repeats a block's title and truncates it on phones. An empty error-budget bar reads as used up. The Add system link has a plus icon, the Embeds nav item has its own icon, and empty-state descriptions no longer contain spaced hyphens. The group editor uses the same "Who can change this" control when adding and editing. A denied system or environment page tells you who can grant access.
