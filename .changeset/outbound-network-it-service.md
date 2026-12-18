---
"@checkstack/test-utils-backend": minor
---

Add the `proxy` service (squid, host port 25128) to the integration-test service registry and `docker-compose-it.yml`: a forward HTTP proxy that reaches in-process servers on the host as `it-host.test`.
