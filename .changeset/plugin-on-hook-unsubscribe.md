---
"@checkstack/backend": patch
---

Fix `onHook` returning a Promise instead of the documented unsubscribe function. Plugins that unsubscribed in a cleanup or shutdown hook (for example the automation entity router) failed with "unsub is not a function"; a failed hook subscription is now logged instead of surfacing as an unhandled rejection.
