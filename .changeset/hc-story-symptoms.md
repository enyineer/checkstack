---
"@checkstack/common": major
"@checkstack/collector-hardware-backend": minor
"@checkstack/healthcheck-browser-backend": minor
"@checkstack/healthcheck-container-backend": minor
"@checkstack/healthcheck-dns-backend": minor
"@checkstack/healthcheck-domain-backend": minor
"@checkstack/healthcheck-grpc-backend": minor
"@checkstack/healthcheck-http-backend": minor
"@checkstack/healthcheck-http-frontend": minor
"@checkstack/healthcheck-imap-backend": minor
"@checkstack/healthcheck-jenkins-backend": minor
"@checkstack/healthcheck-kubernetes-backend": minor
"@checkstack/healthcheck-ldap-backend": minor
"@checkstack/healthcheck-mail-roundtrip-backend": minor
"@checkstack/healthcheck-mqtt-backend": minor
"@checkstack/healthcheck-mysql-backend": minor
"@checkstack/healthcheck-ping-backend": minor
"@checkstack/healthcheck-pop3-backend": minor
"@checkstack/healthcheck-postgres-backend": minor
"@checkstack/healthcheck-push-backend": minor
"@checkstack/healthcheck-rcon-backend": minor
"@checkstack/healthcheck-redis-backend": minor
"@checkstack/healthcheck-script-backend": minor
"@checkstack/healthcheck-smtp-backend": minor
"@checkstack/healthcheck-snmp-backend": minor
"@checkstack/healthcheck-ssh-backend": minor
"@checkstack/healthcheck-tcp-backend": minor
"@checkstack/healthcheck-tls-backend": minor
"@checkstack/healthcheck-websocket-backend": minor
"@checkstack/logstream-backend": minor
"@checkstack/metricstream-backend": minor
"@checkstack/tracestream-backend": minor
---

Every assertable collector result field now declares a required `symptom`: a short lower-case predicate ("stopped receiving samples") that the health-check problem story reads after the failing item's name. Every in-tree collector declares one.

BREAKING CHANGES:
- `AssertableField` (`defineCollectorResult`) and its DTO require `symptom`. A collector that does not set it no longer compiles.
