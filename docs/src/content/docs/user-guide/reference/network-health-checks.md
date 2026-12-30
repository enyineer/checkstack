---
title: "Network health checks"
description: "DNS records and nameserver consistency, TLS protocol and hostname checks, SNMP walks and interface traffic, ping over IPv6 and domain expiry."
---

These check types watch the network layer under your services: names, certificates, devices and domain registrations. Each one reports what it found as fields you grade with rules. A check only fails by itself when the probe could not finish (a timeout, a refused connection, no answer at all); an unexpected answer is a value for your rules.

## DNS lookups

The connection's **Name server** and the item's own take an address or a name (`1.1.1.1`, `ns1.example.com:5353`). A name is looked up first; when that fails, the check fails with the reason instead of reporting an empty answer.

The **DNS lookup** item resolves one record and exposes the values and the record count.

| Field | What it does |
| --- | --- |
| Record type | `A`, `AAAA`, `CNAME`, `MX`, `TXT`, `NS`, `SOA`, `SRV`, `CAA` or `PTR`. |
| Name server | Server to ask for this lookup, as `host` or `host:port`. Empty asks the name server of the check's connection, or the system default. |
| Report DNSSEC validation | Also asks the resolver for its DNSSEC `AD` flag and exposes it as `dnssecValidated`. |

Values are rendered as the zone file shows them:

| Type | Example value |
| --- | --- |
| `SOA` | `ns1.example.com hostmaster.example.com 2024010101 3600 600 86400 60` |
| `SRV` | `10 60 5060 sip.example.com` (priority, weight, port, target) |
| `CAA` | `0 issue "letsencrypt.org"` |
| `PTR` | Enter an IP address; it is turned into its `in-addr.arpa` or `ip6.arpa` name. |

> [!IMPORTANT]
> `dnssecValidated` is the AD flag of the resolver you asked, nothing more. Checkstack does not validate signatures itself. The flag is only meaningful with a validating resolver on a network path you trust, so point the check at your own validating resolver. A resolver that does not validate (an authoritative server, most plain forwarders) reports `false`.

### Nameserver consistency

The **Nameserver consistency** item asks every authoritative nameserver of a zone for the same record, with recursion off, and compares the answers. It catches a stuck zone transfer, a forgotten secondary and a half-finished migration, which one resolver hides.

| Field | What it does |
| --- | --- |
| Name and record type | What to ask. `SOA` shows a stuck transfer as differing serials. |
| Zone | Zone whose nameservers are asked. Leave empty to walk up from the name to the first name that has NS records. |
| Explicit nameservers | Compare these servers (`host` or `host:port`) instead of discovering them. For private or hidden-primary setups. |

| Result field | Meaning |
| --- | --- |
| `consistent` | Every answering server returned the same set of values (order ignored). |
| `distinctAnswers` | How many different answers came back. |
| `nameserverCount`, `answeredCount`, `unreachableCount` | How many servers there are, answered, and did not answer. |
| `perNameserver` | Each server's values, response code and authoritative flag. |

A server that does not answer is counted in `unreachableCount` and left out of the comparison. If no server answers at all, the run fails as a transport failure.

```yaml
# Rules for a consistency check
- field: consistent
  operator: isTrue
- field: unreachableCount
  operator: equals
  value: 0
  severity: degraded
```

## TLS certificate

**Minimum days before expiry** (default 7) decides when a certificate that is still valid counts as a problem: with fewer days left the check is unhealthy. The certificate item shows it as a rule of its own, next to the rules you write. Keep it below the point where your certificates are renewed, often 30 days before they end. A new certificate item also warns (degraded) at 14 days or fewer, so with a minimum below 14 you get the warning first.

To check a server by IP address, enter the address as the host. No server name is sent then, and the certificate has to list the address. Set **Server name (SNI)** when it lists a DNS name instead.

Besides validity and days until expiry, the certificate item now exposes:

| Result field | Meaning |
| --- | --- |
| `protocol`, `protocolVersion` | Negotiated protocol (`TLSv1.3`) and its number (`1.3`). |
| `cipher` | Negotiated cipher suite. |
| `hostnameMatch` | Whether the certificate covers the server name asked for. |
| `trusted` | Whether the system's root certificates trust the certificate. |
| `selfSigned` | Whether the certificate is signed by itself. |

`valid` is true only when the certificate is trusted, covers the server name and is within its validity dates. A new certificate item requires it. To watch a server with a self-signed or privately issued certificate, turn **Reject untrusted certificates** off, remove the `valid` rule and keep a rule on `daysRemaining`.

A minimum TLS version is one rule: `protocolVersion` greater than or equal to `1.2`. The check connects the way your clients do and reports what the server chose; a server that negotiates TLS 1.0 completes the probe and fails the rule.

`hostnameMatch` can only be `false` when **Reject untrusted certificates** is off: with it on, a name mismatch already fails the handshake.

> [!NOTE]
> Two things are deliberately not offered. OCSP revocation status is not available: Bun's TLS stack never delivers the stapled response (the `OCSPResponse` event never fires), so any check built on it would report "no status" for every server. There is no weak-cipher scan either: the TLS library Checkstack runs on cannot offer weak ciphers, so such a scan would pass against every server, including the ones that accept them.

## SNMP

The **SNMP** type now has four items:

| Item | Use it for |
| --- | --- |
| SNMP value | One OID. |
| SNMP multiple OIDs | Several OIDs in one request. Each answer is a row of the OID map. |
| SNMP walk | A subtree, capped at 1000 rows (default 100). `truncated` tells you the cap was hit. |
| Interface traffic and errors | Interface status, traffic and errors from IF-MIB. |

Multi-OID and walk results expose `entryCount`, `missingCount`, `numericCount`, `sum`, `min`, `max`, `avg` and an `entries` map. Grade one OID with a JSONPath rule on `entries`:

```yaml
- field: entries
  jsonPath: "$['1.3.6.1.2.1.2.2.1.8.2'].value"
  operator: equals
  value: 1
```

The interfaces item reads names, `ifOperStatus` and the octet and error counters (64-bit `ifHC` counters when the device has them). With a rate sample (default 1000 ms) it reads the counters twice and reports bit/s and errors/s within the run, so nothing is stored between runs.

| Result field | Meaning |
| --- | --- |
| `interfaceCount`, `upCount`, `downCount` | Interfaces and their status. |
| `totalInBitsPerSecond`, `totalOutBitsPerSecond` | Traffic across the selected interfaces. |
| `busiestInBitsPerSecond`, `busiestOutBitsPerSecond` | The busiest single interface. |
| `errorsPerSecond` | In plus out errors per second. |
| `interfaceDetails` | Per interface: `operStatus`, counters and rates, keyed by name. |

Limit the item to the interfaces you care about (a down management port should not alert), then assert on one of them:

```yaml
- field: interfaceDetails
  jsonPath: "$.eth0.operStatus"
  operator: equals
  value: up
```

## Ping and IPv6

The **ICMP ping** item takes an **IP version**: `auto` (default), `4` or `6`. `auto` pings an IPv6 address over IPv6 and lets the system choose for a hostname; set `6` to ping a hostname over IPv6. On macOS the check uses `ping6`, which has no per-reply timeout, so the whole run is bounded instead.

## Domain expiry

The **Domain expiry** type reads a domain's registration from the registry's RDAP service (found through IANA's bootstrap registry) and exposes:

| Result field | Meaning |
| --- | --- |
| `registered` | `false` when the registry has no such domain. |
| `daysRemaining`, `expiresAt` | Time until the registration expires (negative once expired). |
| `registrar`, `statuses`, `nameservers` | Registrar name, RDAP status codes and nameservers. |

The new-check defaults are `registered` is true and `daysRemaining` greater than 30 (degraded). Enter the registered domain, such as `example.com`, not a subdomain.

Registry answers are cached in the shared platform cache (six hours per domain, 24 hours for the bootstrap), so many checks and pods cost the registry one request per window. A distributed cache backend such as Redis shares that cache across pods; the in-memory backend caches per pod. The type runs on the Checkstack server only, never on a satellite.

A registry that answers 429 or 5xx, or a TLD without an RDAP service, fails the run as a transport failure. Set **RDAP server** in the check to point at a registry that is not in the bootstrap.
