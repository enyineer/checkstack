---
"@checkstack/embed-common": minor
"@checkstack/embed-backend": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/problems-backend": minor
"@checkstack/incident-backend": minor
"@checkstack/maintenance-backend": minor
"@checkstack/slo-backend": minor
"@checkstack/catalog-backend": minor
"@checkstack/dashboards-backend": minor
---

Embed widgets: the widget registry, the read procedures and the default widgets (phase P1a).

- `@checkstack/embed-common`: additive admin procedures on `embedContract` (`getSurfaces` / `setSurfaces` / `listWidgetTypes`) and the Embeds settings page under Organization. The frozen three read procedures and the widget layout schema are unchanged.
- `@checkstack/embed-backend`: wires the widget registry behind `widgetExtensionPoint`, implements `listWidgets` / `resolveWidgetData` / `resolveEntityLinks`, serves the versioned widget JSON Schema at `/api/embed/v1/schemas/widget-layout.v1.json`, registers the per-surface admin toggles, the entity-link provider extension point and the embed AI guidance.
- `@checkstack/healthcheck-backend`, `@checkstack/problems-backend`, `@checkstack/incident-backend`, `@checkstack/maintenance-backend`, `@checkstack/slo-backend`, `@checkstack/catalog-backend`, `@checkstack/dashboards-backend`: contribute the default embed widgets (health, open problems, incidents, maintenance, SLO budget, recent runs, my systems, saved dashboards), each with its own layout.
- `@checkstack/dashboards-backend`: the "Dashboards" AI guide title is shortened so the MCP instructions stay under the 4096-character cap now that the Embeds guide is added.
