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

A check whose target is only a link-local or cloud-metadata address now fails. IPv6 unique-local hosts and private IPv4 work as before, and so does a DNS name server on port 53 at a link-local address.
