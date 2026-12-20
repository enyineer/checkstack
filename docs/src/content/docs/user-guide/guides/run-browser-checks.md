---
title: "Run browser checks"
description: "Run browser checks with the checkstack-browser images, on the core or a satellite: container settings, egress rules, resources, secrets, screenshots and the Test now element picker."
---

A browser check opens a real Chromium, runs your steps (open a page, click, type, assert) and reports the result like any other health check. Chromium is large, so it ships in separate image variants and the normal images stay unchanged. This guide covers which image to run, the container settings it needs, what a browser is allowed to reach, and what a run costs. To build the steps, see [Browser check steps](/checkstack/user-guide/reference/browser-check-model/).

## Pick the image

| Where checks run | Image |
| --- | --- |
| The core | `ghcr.io/enyineer/checkstack-browser` |
| A satellite | `ghcr.io/enyineer/checkstack-satellite-browser` |

See [Container images](/checkstack/user-guide/installation/images/) for all four Checkstack images and a short "Which do I need?" list. Both are the normal image plus a pinned Chromium on a Debian runtime. A node that runs the normal image has no browser. Its Browser check type shows why it is unavailable, and a run fails with the same message instead of failing silently:

```text
Browser unavailable: this node has no browser. Run Checkstack from the checkstack-browser image
(or the satellite from checkstack-satellite-browser), or set CHECKSTACK_BROWSER_EXECUTABLE to a Chromium binary.
```

To pin a browser check to a satellite, run the satellite from the `-browser` image and assign the check to that location. A satellite reports whether its host can run browsers (a Chromium and the kernel sandbox) when it connects and with every heartbeat, so Checkstack refuses to assign a browser check to a satellite on the normal image, with a message that names the satellite and what it lacks. Reporting this does not switch on any telemetry feature of the satellite.

## Container settings

The browser runs inside the same kernel sandbox as [scripts](/checkstack/developer-guide/security/script-sandbox/) (bubblewrap, a filtered network, resource limits), and Chromium's own sandbox stays on. Checkstack never starts Chromium with `--no-sandbox`. If the node cannot provide user namespaces it refuses to run and says what is missing. The container needs what scripts already need, plus the network device:

```bash
docker run -d --name checkstack \
  --security-opt seccomp=checkstack-userns.json \
  --security-opt systempaths=unconfined \
  --device /dev/net/tun \
  ghcr.io/enyineer/checkstack-browser:latest
```

On a host with AppArmor (Ubuntu, Debian), Docker's default AppArmor profile denies the mounts the sandbox makes. If runs fail with `bwrap: ... Permission denied`, add `--security-opt apparmor=unconfined` (or a profile that permits them). On Ubuntu 24.04 also allow unprivileged user namespaces for containers: `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`.

On Kubernetes, use the same seccomp profile and `procMount: Unmasked` as for scripts, and expose `/dev/net/tun`. The profile is `deploy/seccomp/checkstack-userns.json` in the repository (the `checkstack-satellite-browser` image also prints it with `docker run --rm <image> print-seccomp`; the core image does not). On macOS and Windows, Docker Desktop's Linux VM accepts the same options.

## What the browser may reach

The browser sees the network the way an HTTP check does:

- Cloud metadata and link-local addresses are always blocked. You can block more ranges per check under **Blocked IP ranges**.
- Private ranges (10.0.0.0/8 and so on) are reachable by default, because monitoring internal sites is the point.
- The block is enforced by the kernel for everything the page does: the first request, redirects, sub-resources, WebSockets and DNS. A redirect into a blocked range never connects.
- A configured proxy is the egress boundary: the blocked ranges then apply to the proxy's address, as for HTTP checks.
- Certificates added under **Settings > Outbound network > Trusted certificates** are trusted (switch off per check with **Trust Checkstack's certificates**).
- QUIC is off, WebRTC cannot use direct UDP, only http and https pages open, and downloads are blocked.

Each run gets a fresh browser, a private profile directory that is deleted afterwards, and no state from earlier runs. Keep the kernel filter honest: browser checks only run where the sandbox is available.

## Secrets

Use secrets for passwords and tokens the same way script checks do: map a name to a secret under **Secrets used by the steps** (`secretEnv`), and read it in a step as `${{ env.NAME }}`:

```json
{
  "version": 1,
  "secretEnv": { "PASSWORD": "${{ secrets.login_password }}" },
  "steps": [
    { "id": "pw", "type": "fill", "target": { "label": "Password" },
      "value": "${{ env.PASSWORD }}", "sensitive": true }
  ]
}
```

The value is delivered for the run only. Every value resolved from `secretEnv` is masked in every result text, error and capture, and the field it was typed into (and any element that shows it) is painted over in screenshots before the picture is taken. Playwright traces and HAR files are never stored.

## Environments

`{{ environment.baseUrl }}` in a step's text renders per environment, so one check covers staging and production. Env and step references (`${{ ... }}`) are left alone.

## What a run reports

| Metric | Meaning |
| --- | --- |
| `passed`, `failedStep`, `failureClass` | Whether the flow passed, which step stopped it and why: `locator_not_found`, `assertion`, `navigation_timeout`, `script_error` or `transport` |
| `totalMs`, `stepsPassed`, `stepsTotal` | Time and progress |
| `retriesUsed` | 1 when the flow only passed on a second try |
| `locatorFallbacksUsed` | How often a fallback locator was needed (the page changed) |
| `consoleErrors`, `failedRequests`, `blockedRequests` | Page health and what the blocklist stopped |
| `lcpMs`, `cls`, `ttfbMs` | Core web vitals of the final page |
| `lastStatusCode` | HTTP status of the last page |

A missing element, a failed check and a throwing script are results, not errors: the default rule is `passed is true`, and you can assert on any metric. Only a run the browser could not complete (the page did not load, the browser could not start, the run ran out of time) is a transport failure.

With **Retry once before failing** on (the default), a failed flow runs again in a fresh browser before it is reported.

### Screenshots

In a run's detail the screenshots show as one strip of labelled thumbnails (step number and sentence). Click a thumbnail to open it larger and use the arrow keys or **Previous** and **Next** to move between steps.

Every step gets a screenshot (size-capped JPEG). The element the step matched, how many elements the locator matched, and up to three alternative locators when nothing matched are stored with the step. A failing run keeps all of them, a passing one keeps the last page (or every step with **Screenshots: Every step**). They are stored like other captures: for failing runs and the last healthy run per check, and removed with run retention.

### Test now and the element picker

In the editor, **Test steps** runs the whole flow with a screenshot per step, and **Pick on page** on a step runs the steps before it and lets you click the element on the screenshot. See [Browser check steps](/checkstack/user-guide/reference/browser-check-model/) for how the editor uses them.

**Test now** accepts `upToStep` and `snapshot` on the browser flow. It runs the steps up to that step and returns the final screenshot plus a list of the visible elements (role, accessible name, label, test id, text, box, the best locator and how many elements it matches), so an editor can turn a click on the screenshot into a locator. It runs on the core or the satellite you pick, through the normal Test now call. Leave both fields out of a saved check.

## Resources

A running browser uses roughly 300 to 700 MB and one to two cores. Each node runs at most `CHECKSTACK_BROWSER_MAX_CONCURRENCY` browsers at once (default 2); further runs wait up to a third of their timeout for a slot, then fail with a message naming the limit. Size the container memory for `limit x 700 MB` and keep the browser checks' intervals sensible. Every run of a browser check also takes a slot in the slow-check lane, so a check never overlaps with itself on a node; when the lane (`CHECKSTACK_HEALTHCHECK_SLOW_LANE_CAPACITY`, default 3) is full, a run is skipped for that tick.

Per run the sandbox allows up to 4096 processes and threads, 16384 open files and 1 GiB of disk in the private profile directory.

| Setting | Where |
| --- | --- |
| `CHECKSTACK_BROWSER_MAX_CONCURRENCY` | Browsers per node (1 to 32, default 2) |
| `CHECKSTACK_BROWSER_EXECUTABLE` | Chromium binary (set by the images) |

## Keeping the Chromium pin current

The `-browser` images pin the Debian `chromium` package (`CHROMIUM_VERSION` in `Dockerfile.browser` and `Dockerfile.satellite.browser`). Debian removes superseded builds, so a stale pin both ships an unpatched browser and eventually breaks the image build. The daily **Chromium Pin** workflow compares the pin with Debian's archive (the `trixie`, `trixie-updates` and `trixie-security` suites, `amd64` and `arm64`) and opens a pull request with the new pin and a changeset. Run the same check yourself:

```bash
bun run scripts/check-chromium-pin.ts          # exits 1 when the pin is stale
bun run scripts/check-chromium-pin.ts --write  # updates both Dockerfiles and adds the changeset
```

The pull request runs the **Browser image** CI job, which builds the satellite image and runs a browser check on it before the new pin can merge.
