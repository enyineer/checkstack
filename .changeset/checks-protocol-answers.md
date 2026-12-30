---
"@checkstack/healthcheck-mqtt-backend": patch
"@checkstack/healthcheck-snmp-backend": patch
"@checkstack/healthcheck-imap-backend": patch
"@checkstack/healthcheck-postgres-backend": patch
---

Checks report what the server answered:

- An MQTT subscription the broker refuses is recorded as not subscribed, instead of failing the run as unreachable.
- With SNMP version 1, an OID the device does not have is recorded as missing, instead of failing the whole run.
- An IMAP search the server refuses now sets `searchRefused` and reports no count, instead of zero matching messages. A rule on the matching count fails for such a check, because nothing was searched.
- A PostgreSQL query with several statements reports the rows of the statement that returns them, instead of 0 rows. Rules on the row count can end differently after the upgrade.
