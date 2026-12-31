---
title: "Elasticsearch and RabbitMQ presets"
description: "Ready-made HTTP check types for Elasticsearch, OpenSearch and RabbitMQ that fill in the URL path and the rules for you."
---

Elasticsearch, OpenSearch and RabbitMQ speak HTTP and JSON, so they need no plugin of their own. The `healthcheck-presets` plugin adds ready-made types to the HTTP check: a request with the right URL path and the rules for that service already in place.

In the health check editor, open **More types** and pick one. Replace the host in the URL and fill in the credentials; **Basic authentication** is preselected because both services usually need it.

| Type | URL path | Rules it starts with |
| --- | --- | --- |
| Elasticsearch or OpenSearch cluster | `/_cluster/health` | Status not `red` (unhealthy), status `green` and no unassigned shards (degraded), at least one node. |
| RabbitMQ alarms | `/api/health/checks/alarms` | `status` is `ok`. |
| RabbitMQ queue | `/api/queues/%2F/<queue>` | At least one consumer (unhealthy), fewer than 1000 messages (degraded). `%2F` is the default vhost. |
| RabbitMQ cluster overview | `/api/overview` | At least one consumer and fewer than 10000 queued messages (both degraded). |

The rules are ordinary rules on the response body, so change the thresholds like any others:

```yaml
- field: body
  jsonPath: "$.unassigned_shards"
  operator: equals
  value: 0
  severity: degraded
```

## Add your own presets

A plugin contributes templates to a strategy it does not own through `healthCheckTemplateExtensionPoint`. See [Strategies](/checkstack/developer-guide/backend/healthchecks/strategies/#templates-contributed-by-other-plugins).
