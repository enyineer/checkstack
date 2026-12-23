---
"@checkstack/backend": patch
---

A plugin that lists a service in `registerInit({ deps })` now always starts after the plugin that provides it, also when the provider registers the service from its own `init`. Before, the order depended on chance and Checkstack could fail to start with "Service not found".
