---
title: "MQTT health checks"
description: "Check an MQTT broker: connection and sign-in, a publish and subscribe round trip with timing, and the value of a retained topic."
---

The MQTT health check plugin (`healthcheck-mqtt`) connects to a broker and can send a message through it or read a topic. In the health check editor it is the **MQTT** type in the messaging category.

## What it checks

| Item | What it reports |
| --- | --- |
| **MQTT connection** (`session`) | `accepted`, `refusalCode`, `refusalMessage`, `credentialsSent`, `connectMs` and the TLS fields below. |
| **MQTT publish and subscribe** (`roundtrip`) | `delivered`, `subscribed`, `roundTripMs`. Subscribes to a unique topic, publishes and waits for the message. |
| **MQTT topic value** (`retained`) | `received`, `retained`, `payload`, `value` (the payload when it is a number), `waitedMs`. |

A broker that refuses the connection (bad credentials, not authorized), a refused subscription, a message that never comes back and a topic with no message are the broker's answers: fields to grade. A refused connection, a timeout or an unverifiable certificate fails the run.

## Configuration

| Field | What it does |
| --- | --- |
| `host`, `port` | Broker and port (default 1883; 8883 for TLS). Supports templates. |
| `tls` | Connect with TLS. |
| `username`, `password` | Optional sign-in. The password is a secret. |
| `allowInsecureAuth` | Off by default: credentials are not sent over an unencrypted connection. |

Item settings: the round trip takes a `topic` prefix (a unique suffix is added per run), `qos` (0, 1 or 2) and `waitMs`. The topic value item takes the `topic`, `qos` and `waitMs`.

```yaml
strategy: healthcheck-mqtt.mqtt
config:
  host: mqtt.example.com
  port: 8883
  tls: true
  username: monitor
  password: ${{ secrets.MQTT_MONITOR_PASSWORD }}
items:
  - collector: healthcheck-mqtt.roundtrip
    config: { qos: "1", waitMs: 3000 }
    rules: [{ field: delivered, operator: isTrue }, { field: roundTripMs, operator: lessThan, value: 500 }]
  - collector: healthcheck-mqtt.retained
    config: { topic: home/boiler/temperature }
    rules: [{ field: value, operator: lessThan, value: 90 }]
```

## TLS and certificates

The check can verify the server certificate. With **Verify the certificate** on (the default) an untrusted certificate is a handshake that cannot complete, so the run fails at the TLS stage. Turn it off to monitor a server with a self-signed certificate: the certificate is then reported through `certValid`, `certSelfSigned`, `certSubject`, `certIssuer` and `certDaysRemaining`, and your rules decide whether that is healthy. **Trust Checkstack's certificates** adds the certificates from Settings > Outbound network > Trusted certificates to the system roots.

Common TLS fields on the result: `tlsEstablished`, `tlsProtocol`, `certValid`, `certSelfSigned`, `certSubject`, `certIssuer`, `certDaysRemaining`. For example, alert before expiry with `certDaysRemaining greater than 14`.

## Destination guard

Every connection goes through the platform destination guard: the host is resolved, a target in the cloud metadata or link-local ranges is refused, and the connection is pinned to the address that was validated, so a second DNS answer cannot redirect it. Internal addresses stay allowed, because monitoring them is the point.
