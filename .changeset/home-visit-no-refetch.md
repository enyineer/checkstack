---
"@checkstack/frontend-api": patch
"@checkstack/triage-frontend": patch
---

Recording a Home visit no longer invalidates the triage plugin's queries, so Home stops sending `getHomePreferences` and `getScopeSystemIds` twice per page load. Mutations gain an `invalidatesPluginQueries: false` option for the rare write that changes nothing any read shows.
