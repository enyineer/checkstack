---
"@checkstack/catalog-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/test-utils-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/outbound-proxy-backend": patch
"@checkstack/storage-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/notification-backstage-backend": patch
"@checkstack/notification-slack-backend": patch
"@checkstack/notification-smtp-backend": patch
"@checkstack/notification-teams-backend": patch
"@checkstack/notification-telegram-backend": patch
"@checkstack/notification-webex-backend": patch
---

Pages and connection tests say in plain words what went wrong. Public status pages and public dashboards say that they are not available right now, without the reason. The SLO list and the delivery attempts load with the outline of a table instead of a spinner. The storage, telemetry and download tests no longer answer with system codes. The environment switch stays when the list of environments cannot be loaded, so you can still go back to all environments.

`renderPlugin` lets only a signed-in persona read the raw text of an error, as the app does.
