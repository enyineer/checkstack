---
"@checkstack/healthcheck-kubernetes-backend": minor
---

New Kubernetes check type with Workload readiness (Deployment, StatefulSet, DaemonSet rollout), Pod health (readiness, restarts, crash loops, OOM kills), CronJob runs and Node readiness items. Authenticates with a kubeconfig stored as a secret; the pod's own service account is only usable when an administrator sets `CHECKSTACK_KUBERNETES_IN_CLUSTER=true`.
