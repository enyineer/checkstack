---
"@checkstack/healthcheck-mqtt-backend": patch
---

An MQTT check fails at once, with the reason, when the broker closes the connection without answering. Before, it waited until the whole check timed out.
