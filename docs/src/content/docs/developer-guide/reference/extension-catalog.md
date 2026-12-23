---
title: "Extension catalog"
description: "Every frontend slot and backend extension point in Checkstack: id, owning package, context or interface, and where to find a usage example."
---

Every place a plugin can plug into Checkstack. Frontend **slots** are filled with React components (`createSlotExtension`); backend **extension points** are filled in a plugin's `register(env)` (`env.getExtensionPoint(...)`). This catalog is generated from the source by `bun run generate:extension-catalog`, so it always matches the code. Each plugin has its own page with the full context or interface, the owning file and a usage example.

See [Frontend plugins](/checkstack/developer-guide/frontend/plugins/) and [Backend plugins](/checkstack/developer-guide/backend/plugins/) for how plugins are structured.

## Listings

- [Frontend slots](/checkstack/developer-guide/reference/extension-catalog/all-slots/): 72 definitions, one line each.
- [Backend extension points](/checkstack/developer-guide/reference/extension-catalog/all-extension-points/): 68 definitions, one line each.

## Plugins

- [about](/checkstack/developer-guide/reference/extension-catalog/about/): 1 slot, 0 extension points
- [ai-backend-api](/checkstack/developer-guide/reference/extension-catalog/ai-backend-api/): 0 slots, 5 extension points
- [auth](/checkstack/developer-guide/reference/extension-catalog/auth/): 2 slots, 0 extension points
- [auth-backend-api](/checkstack/developer-guide/reference/extension-catalog/auth-backend-api/): 0 slots, 2 extension points
- [automation](/checkstack/developer-guide/reference/extension-catalog/automation/): 1 slot, 0 extension points
- [automation-backend-api](/checkstack/developer-guide/reference/extension-catalog/automation-backend-api/): 0 slots, 8 extension points
- [backend-api](/checkstack/developer-guide/reference/extension-catalog/backend-api/): 0 slots, 6 extension points
- [catalog](/checkstack/developer-guide/reference/extension-catalog/catalog/): 12 slots, 0 extension points
- [catalog-backend-api](/checkstack/developer-guide/reference/extension-catalog/catalog-backend-api/): 0 slots, 1 extension point
- [command-backend-api](/checkstack/developer-guide/reference/extension-catalog/command-backend-api/): 0 slots, 1 extension point
- [dashboards](/checkstack/developer-guide/reference/extension-catalog/dashboards/): 3 slots, 0 extension points
- [dashboards-backend-api](/checkstack/developer-guide/reference/extension-catalog/dashboards-backend-api/): 0 slots, 1 extension point
- [embed-backend-api](/checkstack/developer-guide/reference/extension-catalog/embed-backend-api/): 0 slots, 2 extension points
- [frontend-api, part 1](/checkstack/developer-guide/reference/extension-catalog/frontend-api/) · [frontend-api, part 2](/checkstack/developer-guide/reference/extension-catalog/frontend-api-part-2/): 24 slots, 0 extension points
- [gitops-backend-api](/checkstack/developer-guide/reference/extension-catalog/gitops-backend-api/): 0 slots, 2 extension points
- [healthcheck](/checkstack/developer-guide/reference/extension-catalog/healthcheck/): 6 slots, 0 extension points
- [healthcheck-backend-api](/checkstack/developer-guide/reference/extension-catalog/healthcheck-backend-api/): 0 slots, 3 extension points
- [incident](/checkstack/developer-guide/reference/extension-catalog/incident/): 1 slot, 0 extension points
- [integration-backend-api](/checkstack/developer-guide/reference/extension-catalog/integration-backend-api/): 0 slots, 1 extension point
- [logstream](/checkstack/developer-guide/reference/extension-catalog/logstream/): 1 slot, 0 extension points
- [maintenance](/checkstack/developer-guide/reference/extension-catalog/maintenance/): 1 slot, 0 extension points
- [notification](/checkstack/developer-guide/reference/extension-catalog/notification/): 2 slots, 0 extension points
- [notification-backend-api](/checkstack/developer-guide/reference/extension-catalog/notification-backend-api/): 0 slots, 5 extension points
- [oncall-backend-api](/checkstack/developer-guide/reference/extension-catalog/oncall-backend-api/): 0 slots, 2 extension points
- [outbound-proxy-backend-api](/checkstack/developer-guide/reference/extension-catalog/outbound-proxy-backend-api/): 0 slots, 1 extension point
- [problems](/checkstack/developer-guide/reference/extension-catalog/problems/): 3 slots, 0 extension points
- [problems-backend-api](/checkstack/developer-guide/reference/extension-catalog/problems-backend-api/): 0 slots, 3 extension points
- [satellite-backend-api](/checkstack/developer-guide/reference/extension-catalog/satellite-backend-api/): 0 slots, 1 extension point
- [secrets-backend-api](/checkstack/developer-guide/reference/extension-catalog/secrets-backend-api/): 0 slots, 2 extension points
- [status-page](/checkstack/developer-guide/reference/extension-catalog/status-page/): 4 slots, 0 extension points
- [status-page-backend-api](/checkstack/developer-guide/reference/extension-catalog/status-page-backend-api/): 0 slots, 1 extension point
- [storage-backend-api](/checkstack/developer-guide/reference/extension-catalog/storage-backend-api/): 0 slots, 1 extension point
- [telemetry](/checkstack/developer-guide/reference/extension-catalog/telemetry/): 2 slots, 0 extension points
- [telemetry-backend-api](/checkstack/developer-guide/reference/extension-catalog/telemetry-backend-api/): 0 slots, 3 extension points
- [tips](/checkstack/developer-guide/reference/extension-catalog/tips/): 1 slot, 0 extension points
- [tips-backend-api](/checkstack/developer-guide/reference/extension-catalog/tips-backend-api/): 0 slots, 1 extension point
- [tracestream](/checkstack/developer-guide/reference/extension-catalog/tracestream/): 1 slot, 0 extension points
- [triage](/checkstack/developer-guide/reference/extension-catalog/triage/): 6 slots, 0 extension points
- [triage-backend-api](/checkstack/developer-guide/reference/extension-catalog/triage-backend-api/): 0 slots, 8 extension points
- [updates-backend-api](/checkstack/developer-guide/reference/extension-catalog/updates-backend-api/): 0 slots, 1 extension point
- [usage-reporting-backend-api](/checkstack/developer-guide/reference/extension-catalog/usage-reporting-backend-api/): 0 slots, 1 extension point
- [voice](/checkstack/developer-guide/reference/extension-catalog/voice/): 1 slot, 0 extension points
- [voice-backend-api](/checkstack/developer-guide/reference/extension-catalog/voice-backend-api/): 0 slots, 6 extension points
