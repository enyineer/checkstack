---
"@checkstack/automation-backend": patch
---

`onEntityChanged` work-queue subscriptions now namespace their `workerGroup` with the subscribing plugin's id. Two plugins that picked the same name (healthcheck and push both used `system-cleanup`) collided, and the second subscription was never wired, so push endpoints of a deleted system were only removed by the later sweep.
