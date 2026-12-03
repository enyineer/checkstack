---
"@checkstack/notification-backend": patch
"@checkstack/notification-webhook-backend": patch
"@checkstack/notification-discord-backend": patch
"@checkstack/notification-slack-backend": patch
"@checkstack/notification-gotify-backend": patch
"@checkstack/notification-backstage-backend": patch
---

Close the DNS-rebind window on notification delivery to user-supplied URLs.

The Webhook, Discord, Slack, Gotify, and Backstage channels now deliver through the new `createWebhookFetch` helper (exported from `@checkstack/notification-backend`), built on the platform guarded fetch: the host is resolved once, validated against the same webhook egress denylist as `validateWebhookUrl`, and the connection is pinned to exactly the validated IP. A short-TTL name can no longer pass the pre-flight with a public address and then connect to loopback or the cloud-metadata endpoint. Any 3xx response still fails the delivery closed instead of being followed.

`postJson` accepts a new optional `fetchImpl`, and each of these strategies is now built by a factory that takes an optional `egress` seam (`lookupFn` / `fetchImpl`) so tests no longer need real DNS. No configuration change is required; deliveries through an `HTTP(S)_PROXY` keep using the proxy as before.
