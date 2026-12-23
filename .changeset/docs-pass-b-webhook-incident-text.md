---
"@checkstack/notification-webhook-backend": patch
"@checkstack/incident-common": patch
---

The webhook channel's setup text no longer says that private addresses are blocked: only the Checkstack server itself, link-local and cloud-metadata addresses are. The API docs of `createIncident` name the access it really needs: the Responder role on each referenced system, not manage.
