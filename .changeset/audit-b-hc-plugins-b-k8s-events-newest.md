---
"@checkstack/k8s-events-common": minor
"@checkstack/k8s-events-backend": patch
"@checkstack/satellite": patch
---

Kubernetes event sources keep the newest events when there are more than the maximum per pull, and log a warning that some are missing. They used to stop at the maximum without a warning, which always left out the namespaces that come last in the alphabet.

`@checkstack/k8s-events-common` exports `K8S_EVENTS_TRUNCATED_MESSAGE`.
