---
"@checkstack/ai-backend": patch
"@checkstack/cache-memory-backend": patch
"@checkstack/queue-memory-backend": patch
"@checkstack/notification-webhook-backend": patch
"@checkstack/healthcheck-dns-backend": patch
"@checkstack/healthcheck-http-backend": patch
"@checkstack/healthcheck-redis-backend": patch
"@checkstack/healthcheck-snmp-backend": patch
---

Config forms show labelled choices for the AI model family, DNS record type, HTTP authentication and method, Redis command and the SNMP version, security level and protocols, and duration inputs for the AI spend cap window, the in-memory cache sweep and queue heartbeat intervals and the webhook timeout. Stored values are unchanged. The settings developer guide now describes the `SettingsForm` hints, deep links and guards.
