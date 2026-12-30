---
title: "Protocol checks over raw sockets"
description: How the SMTP, IMAP, POP3, LDAP, MQTT and WebSocket checks open guarded connections and upgrade to TLS, and the helpers you reuse for a new protocol.
---

Health checks that speak a TCP protocol themselves (mail, directory, messaging, WebSocket) share one set of helpers in `@checkstack/net-probe-utils`, so every protocol applies the same destination guard, the same TLS handling and the same result fields. Reuse them when you add a protocol.

## The helpers

| Helper | What it does |
| --- | --- |
| `resolveGuardedTarget({ host })` | Resolves a host and refuses cloud metadata and link-local targets. Returns the validated address to pin to. |
| `withGuardedAddress({ host, attempt })` | For a driver that takes a host name: resolves once, refuses blocked addresses, and hands `attempt` each checked address until one accepts. Pass `tlsServerName(host)` as the TLS server name. |
| `connectGuardedTcp`, `connectGuardedTls` | Open a plain or implicit-TLS connection to the validated address, with a timeout. |
| `upgradeToTls({ socket, host, trust })` | The STARTTLS or STLS upgrade of a connected socket. An untrusted certificate rejects. |
| `SocketLineReader` | Reads CRLF lines. `readReply({ timeoutMs, isLast })` reads one multi-line reply with one timeout for the whole reply. A server that sends more than 1 MB or 1,000 lines fails the read. `detach()` reports bytes the server sent before the handshake, so a plaintext injection attempt is refused. |
| `describeTlsPeer({ socket })` | Protocol, cipher, verification result and certificate fields of a finished handshake. |

Libraries that open their own connection (`imapflow`, `ldapts`, `mqtt`, `ws`) are given the validated address instead of the host name, plus the original name for SNI and certificate verification, so they cannot be redirected by a second DNS answer.

```ts
import {
  connectGuardedTcp,
  upgradeToTls,
  SocketLineReader,
  describeTlsPeer,
} from "@checkstack/net-probe-utils";

const { socket } = await connectGuardedTcp({ host, port: 110, timeoutMs: 5000 });
const reader = new SocketLineReader(socket);
await reader.readLine({ timeoutMs: 5000 }); // +OK greeting
socket.write("STLS\r\n");
await reader.readLine({ timeoutMs: 5000 });
if (reader.detach().leftover) throw new Error("data before the TLS handshake");
const secured = await upgradeToTls({ socket, host, trust: { ca }, timeoutMs: 5000 });
const peer = describeTlsPeer({ socket: secured.socket });
```

## Result fields

Spread `tlsSessionResultFields()` from `@checkstack/healthcheck-common` into a collector's result schema and `tlsSessionResultValues({ peer })` into its result, and `tlsSessionAssertable` into its `defineCollectorResult`. Every protocol then offers the same `tlsEstablished`, `tlsProtocol`, `certValid`, `certSelfSigned`, `certSubject`, `certIssuer` and `certDaysRemaining` fields.

## Transport failure versus metric

Follow [Collector plugin development](/checkstack/developer-guide/backend/healthchecks/collectors/): a refused login, a protocol-level "no" (a `550`, an LDAP result code, a CONNACK refusal) and a server that lacks STARTTLS are the server's answers, so they are metrics. Only a connection that cannot be made or completed (refused, timed out, dropped, unverifiable certificate) fails the run. Never send credentials over an unencrypted connection unless the user turned that on explicitly.

## Tests

Protocol suites run against real servers in `docker-compose-it.yml` (see [Real-protocol integration tests](/checkstack/developer-guide/testing/real-protocol-tests/)): GreenMail and Dovecot for mail, Mosquitto for MQTT, OpenLDAP with and without TLS for LDAP. WebSocket uses an in-process server.

`scripts/egress-guard.test.ts` fails when a check plugin opens a connection (`fetch`, `Bun.connect`, a socket or a database driver) without one of these helpers or `createGuardedFetch`.
