---
"@checkstack/healthcheck-container-backend": minor
"@checkstack/healthcheck-container-common": minor
"@checkstack/healthcheck-dns-backend": minor
"@checkstack/healthcheck-grpc-backend": minor
"@checkstack/healthcheck-http-backend": minor
"@checkstack/healthcheck-jenkins-backend": minor
"@checkstack/healthcheck-mysql-backend": minor
"@checkstack/healthcheck-ping-backend": minor
"@checkstack/healthcheck-postgres-backend": minor
"@checkstack/healthcheck-rcon-backend": minor
"@checkstack/healthcheck-rcon-common": minor
"@checkstack/healthcheck-redis-backend": minor
"@checkstack/healthcheck-script-backend": minor
"@checkstack/healthcheck-snmp-backend": minor
"@checkstack/healthcheck-ssh-backend": minor
"@checkstack/healthcheck-ssh-common": minor
"@checkstack/healthcheck-tcp-backend": minor
"@checkstack/healthcheck-tls-backend": minor
"@checkstack/collector-hardware-backend": minor
"@checkstack/logstream-backend": minor
"@checkstack/metricstream-backend": minor
"@checkstack/tracestream-backend": minor
---

Every health-check strategy now extends `HealthCheckStrategyBase` and declares its transport ref with `defineTransportPlugin`; every collector lists those refs in `supportedPlugins` and types its aggregate from its declared fields. The shared transports export `sshTransportPlugin`, `rconTransportPlugin` and `containerTransportPlugin` from their `*-common` packages.

The script strategy now validates its stored config before it runs, like every other strategy. Stored checks and their ids are unchanged.
