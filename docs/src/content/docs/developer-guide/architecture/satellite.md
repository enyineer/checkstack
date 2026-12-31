---
title: "Satellites"
description: "The satellite protocol: enrollment and token authentication, assignment dispatch, results, and the check on every result that bounds what a satellite reports."
---

A satellite is a lightweight Checkstack agent that runs in a different network
or region and executes health checks on the core's behalf, shipping results
back over a persistent WebSocket connection. The operator-facing model lives in
the [Satellites concept page](/checkstack/user-guide/concepts/satellites/) and
the [Connect a satellite guide](/checkstack/user-guide/guides/connect-a-satellite/).
This page is the developer reference for the protocol, the package split, and
the security invariants that bound a satellite's authority.

## Package split

Five packages make up the satellite system, following the platform's
general-to-specific dependency direction:

| Package | Role |
|---------|------|
| `@checkstack/satellite-common` | Leaf package: the wire protocol (`SatelliteToCoreMessageSchema` / `CoreToSatelliteMessageSchema`), the assignment schema, the management RPC contract, route and signal definitions, and shared constants (heartbeat interval, offline threshold, reconnect backoff). |
| `@checkstack/satellite-backend` | Core-side: the management RPC router, the `SatelliteService` (persistence, token issuance/verification), the WebSocket handler, the config relay, the heartbeat monitor, and the reactive `satellite-connection` entity. |
| `@checkstack/satellite-backend-api` | The contract other plugins' backends import: `satelliteCapabilityExtensionPoint`, `satelliteCheckBridgeExtensionPoint` and the handler, registry and bridge types. No implementation. |
| `@checkstack/satellite` | The agent runtime: the `SatelliteClient` (connect/auth/heartbeat/reconnect), the scheduler, result buffering, the strategy loader, and the sandbox-policy cache. Runs in the remote satellite process. |
| `@checkstack/satellite-frontend` | The admin UI: list, create, and replace-token surfaces. |

The transport is a single WebSocket route. `satellite-backend` registers its
handler under the scoped WS registry with pluginId `satellite`, which is
auto-prefixed, so the endpoint is served at **`/api/ws/satellite`**. The client
derives this URL from its configured core URL, upgrading `http`/`https` to
`ws`/`wss`.

## Enrollment and token authentication

A satellite is enrolled through the management contract in
[`satellite-common/src/rpc-contract.ts`](https://github.com/enyineer/checkstack/blob/main/core/satellite-common/src/rpc-contract.ts),
gated on `satellite.satellite.manage`:

1. An admin calls `createSatellite`. The service generates a
   cryptographically-random token with a recognizable `csat_` prefix, stores
   **only its bcrypt hash**, and returns the plaintext token **once** (it is
   never stored and cannot be retrieved again).
2. The satellite's own UUID (its row `id`) doubles as the `clientId`. There is
   no separate credential record.
3. `rotateSatelliteToken` issues a fresh token and invalidates the previous one
   immediately; `updateSatellite` changes only metadata and leaves the token
   intact.

A replaced token and a deleted satellite also end connections that are already
open. The pod that serves the request emits the internal broadcast hook
`satellite.access.revoked`, and every pod closes all sockets it holds for that
satellite. As a backstop each connection remembers which token it logged in
with and compares it with the stored one: before every secret it hands out, and
otherwise at most 15 seconds before it accepts a message.

On the wire, the satellite must send an `authenticate` message
`{ type, clientId, token }` as its **first** message. The handler in
[`satellite-ws-handler.ts`](https://github.com/enyineer/checkstack/blob/main/core/satellite-backend/src/satellite-ws-handler.ts)
looks the satellite up by `clientId` (an O(1) lookup) and verifies the token
against the stored bcrypt hash:

- On success it replies with `authenticated` (see below) and the connection
  enters the post-authentication state.
- On failure (or any non-`authenticate` first message) it replies with
  `auth_failed` and closes the socket. The client does **not** reconnect on
  `auth_failed` - wrong credentials are terminal.
- A `clientId` that is not a uuid is rejected with `auth_failed` without a
  database lookup (the decoy bcrypt verify still runs, so timing is unchanged).
- Each socket gets exactly one token verification: frames queued behind a
  failed attempt are ignored, and extra `authenticate` frames sent while a
  verification is in flight are dropped.
- A socket that has not authenticated within 30 seconds
  (`SATELLITE_AUTH_DEADLINE_MS`) receives `auth_failed`
  (`Authentication timed out`) and is closed. A real satellite sends
  `authenticate` as its first frame, so this only affects idle or abusive
  clients.
- An error while handling any frame is logged and never escapes the socket
  callback; before authentication it is answered with `auth_failed`.
- When the token is right but the login cannot be completed (the assignments
  cannot be read, for example), the socket is closed without `auth_failed`. The
  agent keeps the checks it has and connects again.

## The assignment dispatch contract

The `authenticated` reply carries the satellite's full configuration:

```ts
{
  type: "authenticated";
  satelliteId: string;
  assignments: SatelliteAssignment[];
  scriptPackagesLockfileHash?: string | null;
  sandboxPolicy?: SandboxPolicy;
  protocolVersion?: number;
  acknowledges?: boolean; // the core confirms heartbeats and results
}
```

Each `SatelliteAssignment` is everything the satellite needs to run one health
check: `configId`, `systemId`, `strategyId`, the strategy `config`, optional
`collectors`, and an `intervalSeconds`. The core re-pushes the full assignment
set on any change via a `config_updated` message, so the satellite always
converges on the authoritative set rather than applying deltas. The stored
configs are sent in the current shape of their strategy and collectors, whatever
version stored them.

The core reads the assignments again whenever something they contain changes: an
assignment, the check (edited, paused, deleted), the system, or an environment.
`healthcheck-backend` listens for these changes on every pod and calls
`notifyAssignmentsChanged()` on the bridge. Per connection:

- one refresh runs at a time, and a change that arrives meanwhile makes it read
  again, so the last set sent is never older than the last change;
- a set that came out the same is not sent;
- when the set cannot be read (the catalog does not answer), the satellite keeps
  the one it has and the read is repeated, first after a second, then at most
  every minute;
- every five minutes the set is read again without a reason.

The agent compares the new set with the one it runs. An unchanged assignment
keeps its schedule, and a run that is in progress when its assignment changes
or goes away is not reported.

Two optional fields ride alongside assignments:

- **`scriptPackagesLockfileHash`** is the desired script-package state. It is
  carried on the `authenticated` reply (and `config_updated`) as the durable
  convergence backstop, so a satellite that missed a live
  `refresh_script_packages` push still reconciles on its next connect.
- **`sandboxPolicy`** is the resolved cluster-wide script-sandbox policy. The
  satellite **fails closed** (denies egress) until it has received a policy, so
  a missing or version-skewed policy can never loosen the sandbox.

Secrets are deliberately NOT part of the assignment payload. When a collector
declares a `secretEnv` mapping, the satellite sends a `request_run_secrets`
message when the run begins; the core resolves **only that collector's declared
refs** (read from the persisted assignment - the satellite does not choose which
secrets) and replies with `run_secrets`. The env map is held in satellite memory
only for the run's lifetime and is never persisted on either side.

## The result contract

The satellite reports each run with a `result` message:

```ts
{
  type: "result";
  configId: string;
  systemId: string;
  status: HealthCheckStatus;
  latencyMs?: number;
  result?: HealthCheckRunResult;   // typed for parity with the local executor
  executedAt: string;
  ageMs?: number;                  // time since the run, by the agent's own timer
  resultId?: string;               // names this one result
  environmentId?: string | null;
}
```

The core dates a run by `ageMs`, counted back from the arrival, because a
satellite's clock may be wrong. An older agent sends no `ageMs`; its runs are
dated by their arrival. `executedAt` never decides.

The core forwards accepted results to the health-check plugin through the
satellite check bridge (`satelliteCheckBridgeExtensionPoint`, owned by
satellite-backend and supplied by healthcheck-backend, which keeps the platform
free of health-check imports; see
[Dependency direction](/checkstack/developer-guide/architecture/dependency-direction/)),
tagged with the satellite's id and a human-readable source label, so a
satellite-collected result is recorded exactly like a locally-executed one. The
same bridge serves a satellite's assignments and resolves its config secrets.
The wire schema of `result` is owned by satellite-common and kept structurally
identical to the canonical health-check run result by a compile-time parity test. 

The agent keeps every result until the core confirms it with a `result_ack`
naming its `resultId`. The core confirms once the run is stored, or once it
refused it for good. A result that is not confirmed within 30 seconds, or whose
connection dropped, is sent again; the core stores the `resultId` with the run
and records it once. After eight unconfirmed attempts the agent gives a
result up. The buffer is bounded and drops its oldest results when full. A core that
does not announce `acknowledges` confirms nothing, and the agent then lets go of
a result when it is sent.

The agent keeps its scheduler running while it is disconnected, with the last
assignments. A run that needs a secret from the core is skipped and runs again
with the next `authenticated`, which also applies any assignment change.

While a secret of the check cannot be read, the core cannot mask it out of the
result. The verdict still counts, but the run is stored without its details.

> [!IMPORTANT]
> **Assertions are evaluated at ingest, on the core.** A satellite never
> evaluates assertions; `ingestSatelliteResult` grades the reported result
> against the check's assertions before storing it, downgrading a
> satellite-reported `healthy` run to `unhealthy` on any assertion failure. This
> needs no wire change and works for every satellite version. Ephemeral result
> fields (for example raw HTTP bodies used only for assertions) are stripped
> after evaluation, so they are never persisted. Because a dropped connection
> buffers results, a flushed run is graded against the configuration that is
> current at ingest time, not at execution time. See
> [Assertion outcomes and analytics](/checkstack/developer-guide/backend/healthchecks/collectors/#assertion-outcomes-and-analytics).

> [!IMPORTANT]
> **A satellite may only report results for the runs it is actually assigned:
> the check, the system and the environment.** The handshake proves WHICH satellite is connected;
> this check proves WHAT it may report for. On connect (and on every
> `config_updated` push) the handler builds a per-connection set of the
> satellite's assigned `(configId, systemId, environmentId)` runs. A run without
> an environment is accepted only for an assignment that has none, or from an
> agent released before 1.0. Each inbound `result` is
> checked against that set; an unassigned run is logged and the single message
> is dropped - the socket is **not** closed, so a stale cache right after a
> reassignment self-corrects on the next push without tearing down legitimate
> results.
>
> Without this authorization, a compromised satellite could forge health data
> for any system: suppress a real outage, raise false alarms, or inject
> payloads into charts and aggregates. The per-connection set is pod-local
> transport bookkeeping (`declareNonReactiveState`); the authoritative
> assignment set lives in the durable healthcheck tables and is re-read on every
> push.

## Liveness and connection state

The satellite sends a `heartbeat` every 15 seconds; the core treats it as
offline after 45 seconds (three missed beats). The core answers each one with
`heartbeat_ack`. An agent that hears nothing from the core for that long
considers the connection dead, drops it and connects again. The single durable source of
truth for liveness is the `lastHeartbeatAt` column on the `satellites` table:
the reactive `satellite-connection` entity's `status` and `lastSeenAt` are
**computed on read** from it, so the entity is globally consistent from any pod
and self-heals - a stale row reads `offline` once the heartbeat ages past the
threshold, even if the pod that owned the socket crashed without writing
offline. The pod-local live-socket registry exists only to route control
messages (config pushes, script-package refreshes, shutdowns) to a socket this
pod physically holds; it is transport infrastructure, never the queryable state.

### Detecting a lost satellite

The heartbeat-check job runs once per tick on whichever pod claims it, so the
monitor reads only durable columns of `satellites`:

| Column | Written by | Used for |
| --- | --- | --- |
| `last_heartbeat_at` | every heartbeat and the `connected` edge; cleared by a clean disconnect | the computed status |
| `last_connection_event` | each edge (`connected`, `disconnected`, `heartbeat_lost`) | which edge happened last |
| `last_connection_event_at` | each edge | how long a disconnected satellite has been gone |
| `connection_id` | the `connected` edge (a random id per authenticated socket) | ignoring the late close of an old socket |

A satellite is lost when it is computed offline and its last edge is
`connected`, or when its last edge is `disconnected` and older than its offline
threshold (a clean disconnect that did not come back). The monitor opens the
"Satellite offline" problem, then flips the edge to `heartbeat_lost`, which
makes the check idempotent on every pod. A failed problem report skips the
flip, so the next tick retries both.

Two cross-pod races are closed in durable state, not in memory:

- A `disconnected` edge is applied only when `connection_id` still names the
  closing socket. During a rolling deploy the satellite reconnects to pod B
  before pod A's close lands; that late close is a no-op.
- A heartbeat returns the recorded edge. When it is not `connected` (the
  monitor saw a pause longer than the threshold, or an older release's late
  close landed), the WebSocket handler re-applies `connected`, which also
  clears the offline problem.

`heartbeat-monitor.it.test.ts` pins both races, the clean-disconnect case and
the migration backfill against a real Postgres.

## How the agent finds plugins

The agent runs the same strategy and collector plugins as the core, through the
same registry classes (`StrategyRegistry`, `CollectorRegistryStore` from
`core/healthcheck-execution`), so ids are qualified and duplicates rejected the
same way. It discovers a plugin from the `checkstack` block of its
`package.json`, never from its directory or package name. Only the fields that
matter here are shown:

```json
{
  "name": "@acme/healthcheck-mainframe-backend",
  "checkstack": {
    "type": "backend",
    "pluginId": "healthcheck-mainframe",
    "satellite": true
  }
}
```

A package with `"satellite": true` in its `checkstack` block (the schema is
`pluginCheckstackBlockSchema` in `core/common/src/plugin-metadata.ts`) is loaded
by the agent; one without it is ignored. The rule lives in
[`core/satellite/src/plugin-discovery.ts`](https://github.com/enyineer/checkstack/blob/main/core/satellite/src/plugin-discovery.ts)
and is shared by the runtime loader and the image prune, so the Docker image
keeps exactly the flagged packages and their dependencies.

The loader scans the monorepo `plugins/` directory, the image's `/app/plugins`,
and every directory listed in `CHECKSTACK_SATELLITE_PLUGIN_DIRS` (separated by the
platform path delimiter, `:` on Linux and macOS):

```bash
CHECKSTACK_SATELLITE_PLUGIN_DIRS=/opt/checkstack/plugins:/srv/extra-plugins
```

### Capability kinds and payload versions

Telemetry capabilities are routed by a wire `kind` qualified by the contributing
plugin: `logstream.forward`, `metricstream.forward`, `tracestream.forward` and
`telemetry.pull`. A handler declares its `payload` as a `Versioned`: schema, version
and migrations. Inbound payloads carry an optional `version`: a payload
newer than the handler's version is refused as a terminal rejection, an older one
is migrated before the handler sees it. See
[Satellite telemetry](/checkstack/developer-guide/backend/satellite-telemetry/#payload-versions).

The advertised capability `telemetry-pull` (stored on the satellite row) is a
separate vocabulary from the wire kind `telemetry.pull`.

### Protocol version

`SATELLITE_PROTOCOL_VERSION` (from `@checkstack/satellite-common`) is announced in
`authenticate` and `authenticated` as the optional `protocolVersion`. It is bumped
only for a change older peers cannot ignore; a peer that omits it counts as the
baseline (1). Core and agent are deployed independently, so each tolerates a
different peer version.

### The check bridge is single-owner

`satelliteCheckBridgeExtensionPoint` accepts exactly one contributor
(`healthcheck-backend`). A second plugin that contributes fails boot with an error
naming both plugins. The internal cluster hooks (`satellite.test-run.requested`,
`satellite.capability-config.changed`, `satellite.access.revoked`) live in an internal module of
`satellite-backend` and are not part of its public surface.

## Control messages

Beyond assignments and results, the core can push:

- `config_updated` - the refreshed assignment set after any change.
- `refresh_script_packages` - reconcile to a new script-package lockfile hash
  (best-effort liveness; the assignment-carried hash is the durable backstop).
- `sandbox_policy` - the new global sandbox policy on change (push-on-change
  relay; the policy in `authenticated` is the durable backstop).
- `script_package_manifest` / `script_package_blob` - replies to the
  satellite's content-addressed package-sync requests, so the satellite pulls
  packages from the core over the authenticated channel rather than a separate
  HTTP surface.
- `heartbeat_ack` / `result_ack` - confirm a heartbeat and a result.
- `shutdown` - the satellite disconnects cleanly. The core does not send it
  today; access ends by closing the socket.

## Test runs

"Test now" on a satellite location sends a `test_run` message: a one-off assignment with every secret already resolved on the core (`runSecrets`, keyed by collector entry id), correlated by `correlationId`. The satellite runs it once through `executeAssignment`, never fetches config secrets for it, and answers `test_result` with either the raw `result` or an `error`. The core grades that result through the same `postProcessCollectorResult` path as a stored run, so every secret of the check is masked out of it before it reaches the editor. Nothing is scheduled, buffered or reported as a run.

The pod that serves the request usually does not hold the satellite's socket, so `satellite-backend` routes it through shared infrastructure (`createSatelliteTestRunRouter`):

1. The requesting pod writes the message to the shared cache under `test-run:req:<id>` (TTL = the timeout) and emits the broadcast hook `satellite.test-run.requested` with only the correlation and satellite ids. The cached message is SEALED with the platform secret encryption (AES-256-GCM under `ENCRYPTION_MASTER_KEY`, the same key every pod holds), so the resolved secrets never sit in clear in Redis or any other cache backend; a cache entry that is not sealed is refused. No secret travels on the event bus.
2. Every pod receives the hook; the one holding the satellite's socket takes the request out of the cache (so it is sent once) and sends it.
3. That pod accepts a `test_result` only from the satellite it sent the test to, once, and writes it, sealed the same way, to `test-run:res:<id>`.
4. The requesting pod polls the cache until the answer arrives or the timeout (the test timeout plus 15 seconds) passes, then deletes both keys. An offline satellite fails at once with a clear error; a timeout fails with `SatelliteTestRunTimeoutError`.

The owning plugin reaches this through `SatelliteCheckBridgeRegistry.runTest`, so `healthcheck-backend` never imports the satellite transport.
