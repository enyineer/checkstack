---
title: "Health & Readiness Probes"
description: The liveness and readiness endpoints of the Checkstack backend, what each one checks, and how to wire them into Kubernetes or Docker.
---

The Checkstack backend exposes two HTTP probes that mirror the
Kubernetes liveness/readiness model. Both endpoints bypass the init gate
so orchestrators can poll the process even before plugins finish
loading.

## Endpoints

### `GET /.checkstack/health` - Liveness

Returns `200 { "status": "ok" }` as long as the process is responding.
Use this for liveness probes - failure means "the process is wedged,
restart it".

### `GET /.checkstack/ready` - Readiness

Returns `200` only when:

- Core init has completed (plugins loaded, routes registered), AND
- Every critical readiness probe registered by the platform and plugins
  is currently passing.

Otherwise returns `503` with `Retry-After`. Response body:

```json
{
  "ready": false,
  "checks": [
    { "name": "core.init", "critical": true, "ok": true, "durationMs": 0 },
    { "name": "queue.connected", "critical": true, "ok": false,
      "message": "queue pool not connected", "durationMs": 12 }
  ]
}
```

While init is in flight, the response is `{ "ready": false, "reason":
"initializing", "checks": [] }` with `Retry-After: 1`.
If init failed permanently (the process is about to exit), it returns
`{ "ready": false, "error": "<message>" }`.

## Plugin-contributed probes

Plugins register readiness probes with `env.registerReadinessCheck`. The host
names the probe `<pluginId>.<name>`, aggregates it into `/.checkstack/ready`
automatically and removes it when the plugin is uninstalled.

```typescript
// in register(env); reported as "<pluginId>.queue-connected"
env.registerReadinessCheck({
  name: "queue-connected",
  critical: true, // default - non-critical probes don't block readiness
  check: async ({ signal }) => ({
    ok: queueClient.isConnected(),
    message: queueClient.isConnected()
      ? undefined
      : "queue pool not connected",
  }),
}););
```

### Probe contract

- **`name`** - globally unique. Duplicates overwrite the prior probe
  with a warning. Convention: `<area>.<state>` (e.g. `queue.connected`,
  `auth.strategy-loaded`).
- **`critical`** - defaults to `true`. Critical probes failing →
  `ready: false`. Non-critical probes are reported in the response but
  don't affect overall readiness.
- **`check`** - async function returning `{ ok, message? }`. **Must
  return quickly** (target <1s). Long-running checks should cache their
  result in the background and read the cached value here, because
  `/.checkstack/ready` is hit by orchestrators on a tight loop.

### Failure handling

- A probe that throws is treated as `ok: false` and its error message
  is surfaced via the `error` field.
- All probes run in parallel - total `/.checkstack/ready` latency ≈ slowest probe.

## Graceful shutdown

On `SIGTERM` or `SIGINT` the backend drains instead of dying mid-request:

1. `/.checkstack/ready` starts returning `503` (`"reason": "shutting down"`) so
   load balancers stop routing to the pod. Optionally the backend waits
   `CHECKSTACK_SHUTDOWN_READINESS_DELAY_MS` here to let endpoint removal propagate.
2. The server stops accepting new HTTP and WebSocket connections from outside.
   Calls it makes to itself on `localhost` are still answered, so requests and
   queue jobs in progress can finish.
3. Plugins stop taking new work: telemetry listeners stop, satellite connections
   get a close frame, and AI chat streams end with a "server restarting" event.
4. Every open WebSocket receives a close frame with code `1001` ("going away"),
   so browsers reconnect to another pod immediately.
5. In-flight HTTP requests finish (bounded to 10 seconds).
6. Plugin shutdown hooks run in reverse dependency order, each with its own
   timeout (default 10 seconds), so buffered state is flushed and timers stop.
7. Remaining WebSockets close, then the event bus and queue workers stop. BullMQ
   lets the job currently running finish; a job that cannot finish in time is
   re-delivered by the queue and is not lost. Script sandbox processes that are
   still running when the process exits are killed.
8. The listener closes, then the metrics exporter, the cache and the database pools close and the process
   exits with code `0`.

A second signal, or exceeding `CHECKSTACK_SHUTDOWN_TIMEOUT_MS` (default 25
seconds), forces exit with code `1`. The default stays below the Kubernetes
`terminationGracePeriodSeconds` default of 30 seconds; if you raise the
timeout, raise the grace period above it.

An error that no code handled is logged with its stack trace and counted in the
metric `checkstack_process_unhandled_errors_total`. After a rejected promise or a
broken connection the process keeps running. After any other error the backend goes
through the same steps and exits with code `1`, so your orchestrator starts it
again. A satellite behaves the same way.

```yaml
spec:
  terminationGracePeriodSeconds: 40
  containers:
    - name: checkstack
      env:
        - name: CHECKSTACK_SHUTDOWN_TIMEOUT_MS
          value: "35000"
```

## Init lifecycle

The backend starts answering `/.checkstack/health` and `/.checkstack/ready` immediately at
process start, but holds all other requests until plugin init is
complete. This protects against the previously-observed race where an
early request would freeze Hono's matcher before plugin routes were
registered. See `core/backend/src/index.ts` for the gate
implementation.

If init throws, the process exits with code `1` so the supervisor
(docker/k8s) restarts cleanly - the backend never serves a
half-initialized state.
