---
"@checkstack/backend-api": patch
"@checkstack/net-probe-utils": minor
"@checkstack/healthcheck-tcp-backend": patch
"@checkstack/healthcheck-tls-backend": patch
"@checkstack/healthcheck-grpc-backend": patch
"@checkstack/healthcheck-ssh-backend": patch
"@checkstack/healthcheck-redis-backend": patch
"@checkstack/healthcheck-mysql-backend": patch
"@checkstack/healthcheck-postgres-backend": patch
"@checkstack/healthcheck-snmp-backend": patch
"@checkstack/healthcheck-dns-backend": patch
"@checkstack/healthcheck-jenkins-backend": patch
"@checkstack/healthcheck-container-backend": patch
"@checkstack/healthcheck-kubernetes-backend": patch
---

Every network check now refuses cloud-metadata and link-local addresses and connects to the address it checked. TLS still verifies the configured name.

A gRPC check with an IPv6 address now connects to the configured port.

A check that targets `169.254.0.0/16`, `fe80::/10` or `fc00::/7` (or a name with any address in these ranges) now fails. This includes IPv6 unique-local hosts and DNS resolvers on link-local addresses. Private IPv4 and loopback addresses work as before.
