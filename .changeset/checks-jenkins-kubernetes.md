---
"@checkstack/healthcheck-jenkins-backend": patch
"@checkstack/healthcheck-kubernetes-backend": patch
---

- The Jenkins node check counts the executors that are running a build, instead of treating all executors of a busy node as busy. Utilization of a single node can read lower than before.
- The Kubernetes CronJob check reads the whole job list instead of its first 500 entries. Past 100,000 jobs it stops and sets the new result `truncated`.
