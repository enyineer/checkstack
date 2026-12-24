---
title: "Kubernetes health checks"
description: "Check Deployments, StatefulSets, DaemonSets, pods, CronJobs and nodes through the Kubernetes API with a read-only kubeconfig."
---

The **Kubernetes** check type reads the Kubernetes API and reports on workloads, pods, CronJobs and nodes. It only ever sends `GET` requests.

## Create a read-only identity

Give Checkstack its own service account with read access and nothing else:

```yaml
apiVersion: v1
kind: ServiceAccount
metadata: { name: checkstack, namespace: monitoring }
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata: { name: checkstack-read }
rules:
  - apiGroups: [""]
    resources: [pods, nodes]
    verbs: [get, list]
  - apiGroups: [apps]
    resources: [deployments, statefulsets, daemonsets]
    verbs: [get, list]
  - apiGroups: [batch]
    resources: [cronjobs, jobs]
    verbs: [get, list]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata: { name: checkstack-read }
roleRef: { apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: checkstack-read }
subjects: [{ kind: ServiceAccount, name: checkstack, namespace: monitoring }]
```

Create a token (`kubectl create token checkstack -n monitoring --duration=8760h`) and build a kubeconfig that uses it. Paste it into the check's **Kubeconfig** field; it is stored as an encrypted secret and never shown again.

A kubeconfig must carry its credentials inline: a token, a client certificate (`client-certificate-data` and `client-key-data`) or basic auth, plus `certificate-authority-data` for a private CA. Kubeconfigs that run a program (`exec`, `auth-provider`) or read files (`tokenFile`, `client-certificate`) are refused with a message saying so; `kubectl config view --raw --flatten` inlines file references.

## Checkstack's own service account (operator opt-in)

If Checkstack runs inside the cluster you can let a check use the pod's service account (**Authentication: Checkstack's own service account**). This is off by default, and only an administrator can turn it on for the whole instance:

```env
CHECKSTACK_KUBERNETES_IN_CLUSTER=true
```

> [!WARNING]
> The pod's service account is Checkstack's identity in your cluster. With the setting on, anyone who can edit a health check can read the cluster with whatever that account may do. Check authors cannot flip the setting (it is an environment variable, not a check field), so leaving it off keeps every check on a credential someone chose to paste. Turn it on only if the pod's account is read-only and you trust everyone who can edit checks.

With the setting off, a check that asks for it fails before any request with a message naming the variable.

## Check items

| Item | Reads | Main result fields |
| --- | --- | --- |
| Kubernetes workload | A Deployment, StatefulSet or DaemonSet | `found`, `desiredReplicas`, `readyReplicas`, `availableReplicas`, `updatedReplicas`, `rolloutComplete`, `rolloutStatus` |
| Kubernetes pods | Pods matching a label selector | `podCount`, `readyCount`, `notReadyCount`, `notReadyPods`, `totalRestarts`, `maxRestarts`, `recentRestarts`, `crashLoopingCount`, `oomKilledRecentCount` |
| Kubernetes CronJob | One CronJob and its Jobs | `found`, `suspended`, `lastSuccessAgeSeconds`, `lastScheduleAgeSeconds`, `activeJobs`, `lastJobStatus` |
| Kubernetes nodes | Nodes, optionally by label | `nodeCount`, `readyCount`, `notReadyCount`, `notReadyNodes`, `unschedulableCount`, `pressureCount` |

`rolloutStatus` follows `kubectl rollout status`: `complete`, `progressing`, `stalled` (a Deployment past its progress deadline), `paused` or `missing`.

Restart counters only ever grow, so **recent restarts** counts containers whose last termination falls inside the **Recent restart window** (60 minutes by default). It is calculated from the API response, so nothing is kept between runs. Pod lists are capped at 500 pods; `truncated` says when more exist.

A missing object is a result, not a failure (`found` is `false`). The check fails as a transport failure when the API server cannot be reached, answers 5xx, or refuses the credentials (401 or 403); the message names the API path so a missing RBAC rule is easy to find.

```yaml
# Rules for a web Deployment
- field: rolloutComplete
  operator: isTrue
- field: readyReplicas
  operator: greaterThanOrEqual
  value: 2
  severity: degraded
```

```yaml
# A backup CronJob that runs every 10 minutes
- field: lastSuccessAgeSeconds
  operator: lessThan
  value: 1500
- field: lastJobStatus
  operator: notEquals
  value: failed
```
