---
title: "WebSocket health checks"
description: "Check a WebSocket endpoint: handshake, headers and subprotocol, a sent message and the reply, and the close code."
---

The WebSocket health check plugin (`healthcheck-websocket`) opens a `ws://` or `wss://` connection and can exchange a message. In the health check editor it is the **WebSocket** type in the application category.

## What it checks

| Item | What it reports |
| --- | --- |
| **WebSocket connection** (`connection`) | `connected`, `upgradeStatus`, `subprotocol`, `viaProxy`, `connectMs` and the TLS fields below. |
| **WebSocket message** (`message`) | `received`, `message`, `messageBytes`, `firstMessageMs`, `closeCode`. Optionally sends a text message first. |
| **WebSocket close** (`close`) | `closed`, `closeCode`, `closeReason`, `closedByServer`, `closeMs`. Put it last: it closes the connection. |

A server that answers the upgrade with `401`, `403` or `404`, no reply within the wait and a close code are completed exchanges: fields to grade (`upgradeStatus`, `received`, `closeCode`). A refused connection, a timeout or an unverifiable certificate fails the run. Check a reply with a rule on `message`, for example `message contains "pong"`.

## Configuration

| Field | What it does |
| --- | --- |
| `url` | `ws://` or `wss://` URL. Supports templates. |
| `subprotocols` | Subprotocols offered in the handshake. |
| `headers` | Extra handshake headers (values support templates). Line breaks are rejected. |
| `bearerToken` | Secret sent as `Authorization: Bearer ...`. |

```yaml
strategy: healthcheck-websocket.websocket
config:
  url: wss://chat.example.com/socket
  subprotocols: [graphql-ws]
  bearerToken: ${{ secrets.CHAT_PROBE_TOKEN }}
items:
  - collector: healthcheck-websocket.connection
  - collector: healthcheck-websocket.message
    config: { send: ping, waitMs: 2000 }
    rules: [{ field: message, operator: contains, value: pong }]
  - collector: healthcheck-websocket.close
```

## TLS and certificates

The check can verify the server certificate. With **Verify the certificate** on (the default) an untrusted certificate is a handshake that cannot complete, so the run fails at the TLS stage. Turn it off to monitor a server with a self-signed certificate: the certificate is then reported through `certValid`, `certSelfSigned`, `certSubject`, `certIssuer` and `certDaysRemaining`, and your rules decide whether that is healthy. **Trust Checkstack's certificates** adds the certificates from Settings > Outbound network > Trusted certificates to the system roots.

Common TLS fields on the result: `tlsEstablished`, `tlsProtocol`, `certValid`, `certSelfSigned`, `certSubject`, `certIssuer`, `certDaysRemaining`. For example, alert before expiry with `certDaysRemaining greater than 14`.

## Destination guard and proxies

Direct connections go to the address the platform guard validated: the connection is pinned to it through the DNS lookup, so a second DNS answer cannot redirect it, and cloud metadata and link-local targets are refused. When `HTTP_PROXY` or `HTTPS_PROXY` applies to the URL (and `NO_PROXY` does not exempt it), the connection goes through that proxy instead. The proxy is then the egress boundary: the guard applies to the proxy host and the proxy resolves the target, exactly as for the HTTP check. Through a proxy the certificate is not reachable, so the certificate fields are empty, and a refused upgrade shows as a failed connection rather than an `upgradeStatus`.

> [!NOTE]
> For `wss://` the certificate is read with one extra handshake to the same pinned address, because the runtime does not expose the TLS state of the WebSocket connection.
