---
title: "Real-protocol integration tests"
description: "How the docker-compose-it.yml stack, the it helpers in test-utils-backend and the protocol-integration CI job let strategies and providers be tested against real servers."
---

Mocked unit tests prove that your code calls a client library; they cannot prove it speaks the protocol correctly. The real-protocol lane runs a stack of real servers (MySQL, SSH, DNS, SNMP, SMTP, LDAP, Keycloak, ...) and lets a strategy or provider talk to them. This page covers the stack, the helpers, the environment variables, and how to run the lane locally and in CI. It builds on the [integration test lane](/checkstack/developer-guide/testing/integration-lane/), which covers Postgres and Redis.

## The rule

> [!IMPORTANT]
> Every strategy or provider that speaks a **self-hostable protocol** gets a real-protocol integration test (`*.it.test.ts`) against a real server. SaaS-only providers (Slack, Jira Cloud, GitHub, ...) get a **contract test against a local stub of their API**, built with `startTestHttpServer`, that asserts the exact request they send and how they handle the documented responses.

Protocols with no container (HTTP, TCP, TLS, webhooks, gRPC, RCON) use in-process servers, see [In-process servers](#in-process-servers).

## The compose stack

`docker-compose-it.yml` at the repo root defines one service per protocol server. Every service has a healthcheck, so `up --wait` returns only when all of them are ready. Images are pinned by tag and digest, and host ports sit in `25000-25999` so the stack never collides with `docker-compose-dev.yml`. Fixtures (zone file, LDIF, realm JSON, test-only SSH keys) live in `test-fixtures/it/`. All credentials are public test values.

| Service | Image | Host port | Fixture and credentials |
|---------|-------|-----------|-------------------------|
| `mysql` | `mysql:8.4` | 25306 | user `ituser`, database `checkstack_it` |
| `postgres` | `postgres:16-alpine` | 25432 | user `ituser`, database `checkstack_it` |
| `minio` | MinIO server (test fixture only, never shipped) | 25900 (S3 API), 25901 (console) | access key `it-minio-access`, bucket `checkstack-it` |
| `redis` | `redis:7-alpine` | 25379 | ACL users `default` (full) and `itreader` (read-only) |
| `ssh` | `linuxserver/openssh-server` | 25022 | user `ituser`, password or key from `test-fixtures/it/ssh/` |
| `dns` | `coredns/coredns` | 25053 (udp+tcp) | zone `it.test` with A, AAAA, CNAME, MX, TXT records |
| `dns-drift` | `coredns/coredns` | 25054 (udp+tcp) | the same zone with a different SOA serial and `drift.it.test` A record, for nameserver-consistency tests |
| `proxy` | `ubuntu/squid` | 25128 | forward proxy without a login; it tunnels to `it-host.test`, which is the machine that runs the tests |
| `snmp` | Alpine + Net-SNMP (built locally) | 25161 (udp) | v2c community `public`, v3 user `itv3` (authPriv, SHA + AES) |
| `mailpit` | `axllent/mailpit` | 25025 (SMTP), 25026 (API) | accepts any auth; read mail over `/api/v1` |
| `mailpit-tls` | `axllent/mailpit` with STARTTLS | 25027 (SMTP), 25028 (API) | accepts any auth; test-only certificate |
| `greenmail` | `greenmail/standalone` (SMTP, POP3, IMAP and their implicit-TLS twins) | 25035 SMTP, 25036 POP3, 25037 IMAP, 25038 SMTPS, 25039 IMAPS, 25040 POP3S | mailbox `ituser` / `it-mail-pass` (`ituser@it.test`); mail sent over SMTP lands in it |
| `dovecot` | `dovecot/dovecot` (IMAP and POP3 that require TLS before login) | 25143 IMAP, 25993 IMAPS, 25110 POP3, 25995 POP3S | any user with password `it-dovecot-pass`; STARTTLS and STLS with the test-only certificate |
| `mosquitto` | `eclipse-mosquitto` | 25883 (password), 25884 (anonymous), 25885 (TLS) | user `ituser` / `it-mqtt-pass`; TLS with the test-only certificate |
| `ldap-tls` | `osixia/openldap` with TLS on | 25390 (StartTLS), 25636 (LDAPS) | same directory as `ldap`, self-signed certificate |
| `gotify` | `gotify/server` | 25080 | admin user `admin` |
| `ldap` | `osixia/openldap` | 25389 | base `dc=checkstack,dc=test`, users `alice` and `bob`, groups `admins` and `operators` |
| `keycloak` | `keycloak` (dev mode) | 25081 (+25090 management) | realm `checkstack-it`, SAML client `checkstack-it-sp`, users `alice` and `bob` |
| `jenkins` | `jenkins/jenkins:lts-jdk21` | 25082 | user `admin` with a fixed API token, job `it-freestyle`, offline node `it-offline-agent` |
| `goalert` | `goalert/goalert` | 25083 | admin user `admin` / `it-goalert-admin-pass` |
| `goalert-db` | `postgres:16-alpine` | none (used by `goalert` only) | database `goalert` |
| `asterisk` | `andrius/asterisk` | 25060 (SIP udp+tcp), 25088 (ARI), 25100-25119 (RTP udp) | PJSIP users `alice` (digest, password `alice-pass`), `bob` (no auth), `carol` (SIP INFO DTMF); scenario chosen by dialed prefix, see `test-fixtures/it/asterisk/extensions.conf` |

The `k3s` service (a single-node Kubernetes for the Kubernetes health check) is heavy (privileged, about 1 GB, 30 to 60 seconds to boot), so it sits behind the `kubernetes` compose profile and is NOT started by `up`. Its suite is opt-in with `describeItOptIn`:

```bash
docker compose -f docker-compose-it.yml --profile kubernetes up -d --wait k3s
CHECKSTACK_IT_KUBERNETES=1 bun run test:it:protocols plugins/healthcheck-kubernetes
```

k3s writes its admin kubeconfig to `test-fixtures/it/k3s/` (git-ignored). The plugin's unit tests run the same collectors against recorded API responses, so the default lanes stay light.

Keycloak and Jenkins run with a capped JVM heap; the whole stack needs roughly 3 GB of Docker memory. The first start pulls the images and takes a few minutes; later starts take about a minute, dominated by Keycloak and Jenkins.

## Run it locally

```bash
bun run it:up            # docker compose -f docker-compose-it.yml up -d --wait
bun run test:it:protocols
bun run it:down          # down -v: also drops the (ephemeral) volumes
```

`test:it:protocols` sets `CHECKSTACK_IT=1` and `CHECKSTACK_IT_PROTOCOLS=1` and runs only the `*.it.test.ts` files that use `describeItService(`. Extra arguments pass to `bun test`, and a path fragment narrows the files:

```bash
bun run test:it:protocols plugins/healthcheck-mysql-backend --bail
```

To run a single file directly:

```bash
CHECKSTACK_IT=1 CHECKSTACK_IT_PROTOCOLS=1 bun test core/test-utils-backend/src/it/services.it.test.ts
```

## Write a test

Import everything from `@checkstack/test-utils-backend`. Use `describeItService` so the suite is skipped unless the lane is on and that service is enabled, and read connection info from `itServices` instead of hard-coding ports.

```ts
import { describeItService, itServices } from "@checkstack/test-utils-backend";
import { expect, it } from "bun:test";
import { createConnection, type RowDataPacket } from "mysql2/promise";

describeItService("mysql", "mysql strategy", () => {
  it("answers SELECT 1", async () => {
    const { host, port, user, password, database } = itServices.mysql;
    const connection = await createConnection({ host, port, user, password, database });
    const [rows] = await connection.query<RowDataPacket[]>("SELECT 1 AS one");
    expect(rows[0]).toMatchObject({ one: 1 });
    await connection.end();
  });
});
```

> [!NOTE]
> Name the file `*.it.test.ts`. Suites in any other file name never run in CI. Each test must clean up what it creates (unique names, delete in `finally`), because the stack is shared by every suite in the run.

## The helpers

All helpers are exported from `@checkstack/test-utils-backend` (source in `core/test-utils-backend/src/it/`).

| Helper | Purpose |
|--------|---------|
| `describeIt(name, fn)` | `describe` that runs only with `CHECKSTACK_IT=1` (suites that need no compose service). |
| `describeItService(service, name, fn)` | `describe` that runs only when `CHECKSTACK_IT=1`, `CHECKSTACK_IT_PROTOCOLS=1` and `service` is not in `CHECKSTACK_IT_SKIP_SERVICES`. |
| `describeItInProcess(name, fn)` | Same lane gate, for suites that start their own server in-process (HTTP, TCP, TLS, gRPC, RCON, vendor API stubs) and need no compose service. |
| `itServices` | Typed, zod-validated connection info for every service (see below). |
| `waitFor({ check, timeoutMs, intervalMs, description })` | Polls until `check` returns a truthy value (a throw counts as "not yet") and returns it. |
| `startTestHttpServer({ handler, tls })` | In-process HTTP(S) server on a free port. Returns `{ url, port, requests, clear, setHandler, stop }`; `requests` logs method, path, headers, body and parsed JSON. |
| `selfSignedTls({ commonName, hosts, notBefore, notAfter })` | Generates a self-signed EC certificate at test time (no OpenSSL, no new dependency). Returns `{ key, cert, ca, fingerprint256, notBefore, notAfter }`. Set `notAfter` for expiring or expired certificates. |
| `freePort()` | An unused TCP port. |
| `startTestRconServer({ password, handler })` | In-process Source RCON server. Returns `{ host, port, commands, stop }`. |

`itServices` exposes, per service (defaults shown in the table above):

```ts
itServices.mysql      // { host, port, user, password, rootPassword, database, url }
itServices.postgres   // { host, port, user, password, database, url }
itServices.minio      // { url, region, bucket, accessKeyId, secretAccessKey }
itServices.redis      // { host, port, user, password, readerUser, readerPassword, url, readerUrl }
itServices.ssh        // { host, port, passwordUser, password, keyUser, keyPath, rsaKeyPath }
itServices.dns        // { host, port, zone, records: { a, aaaa, cname, mx, txt, missing } }
itServices.dnsDrift   // the same shape as dns
itServices.proxy      // { host, port, url }
itServices.snmp       // { host, port, community, sysDescr, v3: { user, authProtocol, authKey, privProtocol, privKey } }
itServices.mailpit    // { host, smtpPort, apiPort, apiUrl, tls: { smtpPort, apiPort, apiUrl } }
itServices.greenmail  // { host, smtpPort, pop3Port, imapPort, smtpsPort, imapsPort, pop3sPort, account }
itServices.dovecot    // { host, imapPort, imapsPort, pop3Port, pop3sPort, user, password, caPath }
itServices.mosquitto  // { host, port, anonymousPort, tlsPort, user, password, caPath }
itServices.ldapTls    // { host, port, ldapsPort, baseDn, adminDn, adminPassword, usersDn }
itServices.gotify     // { host, port, url, adminUser, adminPassword }
itServices.ldap       // { host, port, url, baseDn, adminDn, adminPassword, usersDn, groupsDn, users, groups }
itServices.keycloak   // { host, port, managementPort, url, realm, samlClientId, samlDescriptorUrl, adminUser, adminPassword, users }
itServices.jenkins    // { host, port, url, user, apiToken, password, freestyleJob, offlineNode }
itServices.goalert    // { host, port, url, adminUser, adminPassword }
itServices.asterisk   // { host, port, ariPort, ariUrl, ariUser, ariPassword, rtpPortMin, rtpPortMax, users }
```

## Environment variables

| Variable | Effect |
|----------|--------|
| `CHECKSTACK_IT=1` | Turns on the integration lane (required for every `*.it.test.ts` gate). |
| `CHECKSTACK_IT_PROTOCOLS=1` | Turns on `describeItService` suites. Without it the plain `integration` job skips them, because that job has none of these services. |
| `CHECKSTACK_IT_SKIP_SERVICES` | Comma separated service names to skip, for example `keycloak,jenkins` on a small machine. Unknown names throw. |
| `CHECKSTACK_IT_<SERVICE>_HOST`, `CHECKSTACK_IT_<SERVICE>_PORT` | Override one service's host or port. `<SERVICE>` is the compose name in capitals, with `_` for `-` (`DNS_DRIFT`, `LDAP_TLS`). |
| `CHECKSTACK_IT_<NAME>` | Override a further port of a service. `<NAME>` is one of `MAILPIT_API_PORT`, `MAILPIT_TLS_PORT` and `MAILPIT_TLS_API_PORT`, `KEYCLOAK_MANAGEMENT_PORT`, `ASTERISK_ARI_PORT`, `GREENMAIL_POP3_PORT`, `GREENMAIL_IMAP_PORT`, `GREENMAIL_SMTPS_PORT`, `GREENMAIL_IMAPS_PORT`, `GREENMAIL_POP3S_PORT`, `DOVECOT_IMAPS_PORT`, `DOVECOT_POP3_PORT`, `DOVECOT_POP3S_PORT`, `MOSQUITTO_ANONYMOUS_PORT`, `MOSQUITTO_TLS_PORT`, `LDAP_TLS_LDAPS_PORT`. |
| `CHECKSTACK_IT_SSH_KEY_PATH`, `CHECKSTACK_IT_SSH_RSA_KEY_PATH` | Override the SSH private key files. |

## In-process servers

Some protocols need no container, because an in-process server is faster and gives the test full control:

- **HTTP, webhooks, TLS**: `startTestHttpServer` (pass `tls: selfSignedTls()` for HTTPS), or `node:net` and `node:tls` servers.
- **gRPC**: run a `@grpc/grpc-js` health server in the test, on `freePort()`. The dependency belongs to the plugin under test.
- **RCON**: `startTestRconServer`. A real game server is too heavy for CI, and RCON is a small, fully specified protocol.

## CI

The `protocol_integration` job (display name "Protocol integration") in `.github/workflows/pr-checks.yml` checks out the repo, installs dependencies, runs `docker compose -f docker-compose-it.yml up -d --wait`, then `bun run test:it:protocols`, and always runs `docker compose down -v`. On failure it appends the service logs to the output. It uploads `protocol-integration-output`, which the `Report` job turns into a "Protocol integration" row on the PR, with the fix hint "start the stack with `bun run it:up`, then run `bun run test:it:protocols`". The timeout is 30 minutes.

### Kubernetes and browser image lanes

Two heavier lanes run only for a PR that touches what they exercise. A `scope` job decides from the PR's diff (the `Change scope` job in `pr-checks.yml`); when it says no, the lane is skipped, which the `Report` job counts as passing.

- **Kubernetes integration** (`kubernetes_integration`): starts the `k3s` service of the `kubernetes` compose profile and runs `CHECKSTACK_IT_KUBERNETES=1 bun run test:it:protocols plugins/healthcheck-kubernetes`. It runs when `plugins/healthcheck-kubernetes-backend`, the k3s fixtures, the IT helpers or the compose file change.
- **Browser image** (`browser_image`): builds `Dockerfile.satellite.browser`, runs it the way an operator does against a real core, and waits for a goto + check flow to pass on it (`core/e2e/satellite-browser-image.e2e.it.test.ts`, gated on `CHECKSTACK_BROWSER_IMAGE_E2E=<image>`). It runs when the browser plugin, the satellite, the sandbox, the seccomp profile or the browser Dockerfiles change.

Run the browser image lane locally (Docker, and the dev Postgres from `.env`):

```bash
docker build -f Dockerfile.satellite.browser -t checkstack-satellite-browser:local .
CHECKSTACK_BROWSER_IMAGE_E2E=checkstack-satellite-browser:local \
  bun --env-file=.env test core/e2e/satellite-browser-image.e2e.it.test.ts
```

> [!NOTE]
> The `linux/amd64` image cannot run a browser under QEMU user-mode emulation (for example on an Apple silicon Mac): bubblewrap's mounts are not implemented there and the run reports `bwrap: Can't open source /usr: Function not implemented`. The image builds and Chromium starts under emulation; run the lane on a native amd64 host (CI does).

## Adding a service

1. Add the service to `docker-compose-it.yml` with a pinned `tag@digest` image, a healthcheck and a port in `25000-25999`.
2. Put fixtures under `test-fixtures/it/`.
3. Add its connection info to `core/test-utils-backend/src/it/services.ts` (defaults must match the compose file) and its name to `IT_SERVICE_NAMES`.
4. Add a smoke case to `core/test-utils-backend/src/it/services.it.test.ts`.
