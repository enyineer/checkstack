---
"@checkstack/frontend": patch
"@checkstack/signal-frontend": minor
---

Open pages refresh when the live connection comes back after an interruption, for example an update of the server or a proxy that closed it. Plugins installed or removed meanwhile appear or disappear without a reload.

`@checkstack/signal-frontend` has a new hook `useSignalReconnected`.
