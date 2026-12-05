# @checkstack/healthcheck-execution

## 0.35.9

### Patch Changes

- Updated dependencies [8b8bc53]
  - @checkstack/backend-api@0.38.0

## 0.35.8

### Patch Changes

- @checkstack/backend-api@0.37.1

## 0.35.7

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [114acf5]
- Updated dependencies [4a4dce4]
  - @checkstack/common@0.25.0
  - @checkstack/backend-api@0.37.0
  - @checkstack/template-engine@0.5.1

## 0.35.6

### Patch Changes

- b946952: Harden the SSH, PostgreSQL, MySQL, and Container health-check transports. Every new option is optional and defaults to the previous behavior, so stored check configs keep working unchanged.

  - **SSH**: new optional `hostKeyFingerprint` (`SHA256:...` as printed by `ssh-keygen -lf`, or an MD5 hex fingerprint). When set, a server presenting a different host key fails the run with a clear host-key verification error (a transport failure). Command stdout/stderr are now buffered up to 1 MiB each; larger output is truncated with a `[output truncated ...]` marker while the exit code is kept. The SSH connection is destroyed when the handshake fails or the run times out.
  - **PostgreSQL**: new optional `sslRejectUnauthorized` (default `false`, the previous behavior) and `sslCa` (PEM). Queries are bounded by a server-side `statement_timeout` and a client `query_timeout` equal to the check timeout, and the connection is closed when the run times out or the connect fails.
  - **MySQL**: new optional `ssl` (default off), `sslRejectUnauthorized` (default `false`), and `sslCa`. Queries carry a per-query timeout equal to the check timeout, and the connection is closed when the run times out.
  - **Container**: runtime API responses are capped at 5 MiB before JSON parsing (a larger response is a transport failure). New opt-in operator env var `CHECKSTACK_CONTAINER_SOCKET_ALLOWLIST` (comma-separated absolute socket paths) restricts which unix sockets checks may use; unset keeps the previous behavior.
  - **Execution engine**: the hard-timeout timer is now cleared as soon as a run settles, the run aborts an `AbortSignal` on timeout, and a client whose build completes after the timeout is closed instead of leaked.
  - **backend-api**: `HealthCheckStrategy.createClient` accepts an optional second argument `{ signal?: AbortSignal }` (`HealthCheckClientOptions`), and `CollectorStrategy.execute` receives an optional `signal`. Both are optional, so existing strategies and collectors compile and behave unchanged.

- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [f99ca21]
  - @checkstack/backend-api@0.36.0
  - @checkstack/common@0.24.1
  - @checkstack/template-engine@0.5.0

## 0.35.5

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4

## 0.35.4

### Patch Changes

- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/backend-api@0.35.3

## 0.35.3

### Patch Changes

- Updated dependencies [68ef4b2]
  - @checkstack/backend-api@0.35.2

## 0.35.2

### Patch Changes

- @checkstack/backend-api@0.35.1

## 0.35.1

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/backend-api@0.35.0
  - @checkstack/template-engine@0.4.13

## 0.35.0

### Minor Changes

- be74b01: Expand system/environment custom fields in satellite health checks, via one shared execution engine

  Thanks to @stuajnht for reporting: a system or environment custom field
  referenced with `{{ system.metadata.<key> }}` / `{{ environment.<key> }}` in a
  health check was NOT expanded when the check ran on a satellite - the raw
  template reached the probe. The core queue executor grew a per-run templating
  pass, but the satellite's execution loop was a hand-maintained COPY that never
  did, so the two drifted.

  The fix removes the copy. A new lean package `@checkstack/healthcheck-execution`
  owns the shared execution engine - render the strategy + collector
  `x-templatable` fields against the run's environment/system context, build the
  transport client, run the collectors, close the client - and BOTH the core
  queue executor and the satellite now run through it. Templating, the
  secret-then-template ordering, and the per-collector fan-out therefore cannot
  drift between core and satellite again. Each side keeps only its genuine edges
  as injected hooks: the core resolves secrets from its database and does
  migrate-on-read; the satellite resolves them just-in-time over its socket.

  Also fixed: transport sub-phase timings (DNS / connect / TLS / wait / transfer)
  are now measured AT THE PROBE and reported by satellites, so a satellite run's
  `metadata.timings` matches a local run's. The core cannot derive the timing of a
  probe it did not run - and may have no route to a target a satellite can reach -
  so the satellite must produce these; the core persists them as-is.

### Patch Changes

- @checkstack/backend-api@0.34.1
