---
"@checkstack/status-page-backend": major
"@checkstack/status-page-common": major
"@checkstack/status-page-frontend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/announcement-backend": patch
"@checkstack/announcement-frontend": patch
---

Status-page widgets are typed end to end.

- `defineWidgetType({ config, dtoSchema, ... })` (status-page-backend) builds a widget registration. Every handler gets the PARSED config (migrations and defaults applied), and `resolvePublic` / `resolveDetail` must return the DTO type, so a wrong shape is a compile error. The service still validates the result against `dtoSchema` at runtime. `idNamespace` moves into the definition.
- `defineStatusWidgetRenderer` takes the widget's `dtoSchema` and a component typed as `StatusWidgetRendererProps<TDto>`; the wrapper parses the data and renders nothing when it does not match. `statusWidgetRenderer({ dtoSchema, component })` is the same wrapper for renderer maps. The built-in DTO types (`BannerDto`, `IncidentsDto`, ...) are exported.
- The healthcheck, incident, maintenance, announcement and content widgets and the built-in renderers use them, without their hand-written parses. Persisted widget ids and stored page configs are unchanged.

BREAKING CHANGES:
- `statusWidgetTypeExtensionPoint.register` and `WidgetTypeRegistry.register` accept only a `defineWidgetType` registration (`WidgetTypeRegistration`). Wrap the definition in `defineWidgetType` and pass `idNamespace` there instead of spreading it in.
- `defineStatusWidgetRenderer` requires `dtoSchema`, and `component` receives the parsed DTO.
- `@checkstack/status-page-common` now has `react` as a dependency.
