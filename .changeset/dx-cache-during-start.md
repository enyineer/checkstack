---
"@checkstack/backend": patch
---

The cache works from `afterPluginsReady` on. Until now it only started after every plugin had, so what plugins wrote or invalidated while starting was dropped: with Redis, permissions cached by the previous version stayed in use for up to a minute after an upgrade. An invalidation made even earlier is carried out as soon as the cache serves.
