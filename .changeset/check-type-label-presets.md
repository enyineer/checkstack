---
"@checkstack/healthcheck-common": patch
---

`checkTypeLabel` keeps naming a plain HTTP check "Website or API" when preset plugins add templates that start with the same collector (Elasticsearch, RabbitMQ). The strategy's own template wins over presets.
