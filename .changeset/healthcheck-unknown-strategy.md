---
"@checkstack/healthcheck-backend": patch
---

A health check with an unknown strategy or collector id (for example `healthcheck-tcp` instead of `healthcheck-tcp.tcp`) is now refused with a `BAD_REQUEST` naming the id and the available ones, on create, create-and-assign and update, instead of being accepted and silently never running. Create and create-and-assign also validate the strategy and collector configs against their schemas. A stored check whose strategy is no longer installed now records an unhealthy run ("Strategy X is not installed") on every tick instead of staying `unknown`; stored configurations are not changed or removed.
