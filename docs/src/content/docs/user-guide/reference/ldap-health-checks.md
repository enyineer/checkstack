---
title: "LDAP health checks"
description: "Check a directory server over LDAP: StartTLS or LDAPS, bind result and time, and search result count with selected attributes."
---

The LDAP health check plugin (`healthcheck-ldap`) connects to a directory server, binds and runs searches. In the health check editor it is the **LDAP** type in the infrastructure category.

## What it checks

| Item | What it reports |
| --- | --- |
| **LDAP bind** (`bind`) | `bound`, `attempted`, `resultCode`, `message`, `skippedReason`, `starttlsRefusedCode`, `bindTimeMs` and the TLS fields below. |
| **LDAP search** (`search`) | `searchOk`, `resultCode`, `message`, `resultCount`, `sizeLimitReached`, `entries` (JSON of the first entries), `values` (their attribute values), `searchTimeMs`. |

A rejected bind (`49`), a missing base DN (`32`), insufficient access (`50`) and a search that finds nothing are the server's answers. A search with no results is a successful search with `resultCount 0`. Only a refused connection, a timeout, a dropped connection or an unverifiable certificate fails the run.

## Configuration

| Field | What it does |
| --- | --- |
| `host`, `port` | Server and port (default 389; 636 for LDAPS). Supports templates. |
| `security` | `starttls` (default), `ldaps` or `none`. |
| `bindDn`, `bindPassword` | Simple bind. The password is a secret. Leave empty for an anonymous session. |
| `allowInsecureBind` | Off by default: credentials are not sent over an unencrypted connection. |

Search item settings: `base` (base DN), `filter`, `scope` (`sub`, `one`, `base`), `attributes`, `sizeLimit` and `reportEntries`. The `entries` field supports JSONPath rules such as `$[0].mail`.

```yaml
strategy: healthcheck-ldap.ldap
config:
  host: ldap.example.com
  security: starttls
  bindDn: cn=monitor,dc=example,dc=com
  bindPassword: ${{ secrets.LDAP_MONITOR_PASSWORD }}
items:
  - collector: healthcheck-ldap.bind
    rules: [{ field: bindTimeMs, operator: lessThan, value: 500 }]
  - collector: healthcheck-ldap.search
    config: { base: "ou=people,dc=example,dc=com", filter: "(uid=svc-account)", attributes: [mail] }
    rules: [{ field: resultCount, operator: equals, value: 1 }]
```

## TLS and certificates

The check can verify the server certificate. With **Verify the certificate** on (the default) an untrusted certificate is a handshake that cannot complete, so the run fails at the TLS stage. Turn it off to monitor a server with a self-signed certificate: the certificate is then reported through `certValid`, `certSelfSigned`, `certSubject`, `certIssuer` and `certDaysRemaining`, and your rules decide whether that is healthy. **Trust Checkstack's certificates** adds the certificates from Settings > Outbound network > Trusted certificates to the system roots.

Common TLS fields on the result: `tlsEstablished`, `tlsProtocol`, `certValid`, `certSelfSigned`, `certSubject`, `certIssuer`, `certDaysRemaining`. For example, alert before expiry with `certDaysRemaining greater than 14`.

## Destination guard

Every connection goes through the platform destination guard: the host is resolved, a target in the cloud metadata or link-local ranges is refused, and the connection is pinned to the address that was validated, so a second DNS answer cannot redirect it. Internal addresses stay allowed, because monitoring them is the point.
