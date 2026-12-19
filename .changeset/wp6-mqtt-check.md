---
"@checkstack/healthcheck-mqtt-backend": minor
---

New MQTT health check (`mqtt`): connection with optional TLS and credentials, a publish and subscribe round trip (`roundTripMs`, QoS 0 to 2) and a topic value item that reads a retained message and exposes a numeric payload as `value`. A CONNACK refusal, a refused subscription and a missing message are metrics.
