---
"@checkstack/healthcheck-jenkins-backend": patch
"@checkstack/healthcheck-kubernetes-backend": patch
---

- The Jenkins node check counts the executors that are running a build, instead of treating all executors of a busy node as busy. Utilization of a single node can read lower than before.
- The Kubernetes CronJob check reads the whole job list. A namespace with more than 5000 jobs now fails with a message, instead of reporting a status from part of the list.
