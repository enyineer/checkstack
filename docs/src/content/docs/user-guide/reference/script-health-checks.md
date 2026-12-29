---
title: "Script health checks"
description: Run shell scripts and inline TypeScript or JavaScript modules as health checks, in an isolated runner with editor completion and imports.
---

> [!NOTE]
> For developers writing custom strategies, see [Health Check Strategy Development](/checkstack/developer-guide/backend/healthchecks/strategies/).

The Script health check plugin exposes two collectors that run on whatever
satellite the check is bound to:

- **Shell script** - your text is fed to `sh -c`, so pipes, redirects,
  variable expansion, `if`/`for`/`while`, command substitution, etc.
  behave exactly like they do in a terminal.
- **TypeScript script** - your text is executed as a real ES module by a
  freshly-spawned Bun subprocess, so you can `import` from `node:os`,
  `node:fs/promises`, `node:child_process` and so on, use top-level
  `await`, and return your result via `export default`.

Use shell when the check is naturally a one-liner over the system
(`awk`, `curl`, `df`, ...); use inline TS/JS when you want a real
programming language with the Node/Bun standard library at hand.

## How a script run is graded

A script run ends in one of two ways, and they are graded differently:

| The run... | Shell script | TypeScript script |
| --- | --- | --- |
| could not complete | The script could not start, or ran past `timeout`. The run fails before any rule is checked. | The script threw, had a syntax error, or ran past `timeout`. The run fails before any rule is checked. |
| completed | Any exit code, `0` or not. `exitCode` and `success` are results your rules grade. | The returned `success`, `message` and `value` are results. Returning `success: false` is your own verdict and fails the run with your `message`. |

For a shell script that means a non-zero exit is never a failure by
itself: a new shell check item starts with the default rule **Exit code
equals 0**, and you can change it (for example to **Exit code equals 1**
when "not found" is the healthy state, or to an **Any of** group of
accepted codes). For an inline script, prefer returning a number as
`value` and grading it with a rule (**Value is less than 0.6**) over
hard-coding a threshold in the script: the rule is editable without code,
shows up in the result, and can be marked degraded instead of unhealthy.

## Shell scripts

The collector takes one field, `script`, plus optional `cwd`, `env`,
`secretEnv` and `timeout`. It records these assertable fields:

| Field | Kind | Meaning |
| --- | --- | --- |
| `exitCode` | number | The script's exit code. Default rule: equals 0. |
| `success` | boolean | `true` when the exit code is 0 and the script did not time out. |
| `stdout`, `stderr` | text | The captured output streams (secrets masked). |
| `executionTimeMs` | duration (ms) | How long the script ran. |
| `timedOut` | boolean | `true` when the script ran past `timeout`. |

A non-zero exit is a completed run, not a failure by itself (see the table
above). Only a script that cannot start or that runs past `timeout` fails
the run outright. stdout and stderr are captured and shown with the run.

### Example - exit non-zero when the 1-minute load average exceeds 0.60

```sh
load=$(uptime | sed 's/.*load average[s]*: //' | awk '{ print $1 }' | tr -d ',')
awk -v l="$load" -v t=0.60 'BEGIN { exit (l+0 > t) ? 1 : 0 }'
echo "load_ok=$load"
```

That works precisely because the script is run through `sh -c` -
`awk`, the `$(...)` command substitution, the pipes, and the `-v` flag
passing are all handled by the shell, not by `Bun.spawn` parsing argv.

> [!NOTE]
> The shell is plain `sh`, not bash, also when the script starts with a bash
> `#!` line. Use `set -eu` (`-o pipefail` is not available everywhere) and
> avoid arrays, `[[ ... ]]` and `<<<`.

We use `uptime | …` rather than `awk '{print $1}' /proc/loadavg` so
the same script runs on Linux _and_ macOS satellites. The two `uptime`
formats differ slightly (Linux: `load average: 0.00, 0.01, 0.05`;
macOS: `load averages: 0.45 0.55 0.65`); the `sed`/`tr` pipeline above
handles both.

### Available environment variables

The satellite forwards only a curated whitelist to the script:
`PATH`, `HOME`, `USER`, `LANG`, `LC_ALL`, `LC_CTYPE`, `TZ`, `TMPDIR`,
`HOSTNAME`, `SHELL`. **Everything else is stripped**, including any
secrets the satellite process itself was started with. You can add
custom vars (e.g. `API_TOKEN`) via the collector's `env` field, in
which case they're merged on top of the whitelist for that one
invocation.

### Run context (reserved variables)

The satellite also injects a set of reserved variables that describe
the run, so the script knows which check and which system it's running
for:

- `CHECKSTACK_CHECK_ID` - the health check configuration id.
- `CHECKSTACK_CHECK_NAME` - the check's display name (falls back to the id).
- `CHECKSTACK_CHECK_INTERVAL_SECONDS` - the configured run interval in seconds.
- `CHECKSTACK_SYSTEM_ID` - the id of the system being checked.
- `CHECKSTACK_SYSTEM_NAME` - the system's display name (falls back to the id).

When the run resolved an environment for the system, the satellite also
injects the environment's id, name, and one variable per custom field:

- `CHECKSTACK_ENV_ID` - the environment id.
- `CHECKSTACK_ENV_NAME` - the environment's display name.
- `CHECKSTACK_ENV_<FIELD>` - one variable per custom field, where `<FIELD>`
  is the field key normalized to `UPPER_SNAKE_CASE`. A camelCase key is split
  on its boundaries, so `baseUrl` becomes `CHECKSTACK_ENV_BASE_URL` and
  `region` becomes `CHECKSTACK_ENV_REGION`. Non-string values are stringified
  (numbers and booleans verbatim, objects and arrays as JSON).

> [!NOTE]
> If two custom field keys normalize to the same variable name (for example
> `baseUrl` and `base-url`), the first one wins and the later one is skipped
> with a warning, rather than silently overwriting. When the run has no
> environment (the system has none, or the assignment opts out), no
> `CHECKSTACK_ENV_*` variables are injected.

These are merged on top of the whitelist for that one invocation. A
user-supplied `env` value with the same name overrides the injected
one (including any `CHECKSTACK_ENV_*` variable).

The shell editor suggests `CHECKSTACK_ENV_ID` and `CHECKSTACK_ENV_NAME`
in its `$` completion. The per-field `CHECKSTACK_ENV_<FIELD>` names are not
listed, because a check is authored independently of the systems (and their
environments) it targets, so the concrete field keys are not known at edit
time.

```sh
echo "checking ${CHECKSTACK_CHECK_NAME} for system \"$CHECKSTACK_SYSTEM_NAME\""
echo "next run in ${CHECKSTACK_CHECK_INTERVAL_SECONDS}s"
echo "base url for this environment: ${CHECKSTACK_ENV_BASE_URL}"
```

### Working directory

`cwd` is optional and defaults to the satellite's current directory.
Set it explicitly when your script reads relative paths.

## Secrets in scripts

Both collectors take a `secretEnv` mapping from an environment variable
name to a stored secret, for example
`{ "API_TOKEN": "${{ secrets.payments-token }}" }`. Only the secrets you
name are resolved, for this one run, and injected as environment
variables: `$API_TOKEN` in a shell script, `process.env.API_TOKEN` in an
inline script. On a satellite they are delivered just in time over the
encrypted channel and never written to disk. Their values are masked out
of stdout, stderr, the message and the error before the result leaves
the satellite.

The editor knows the names you mapped: `$API_TOKEN` appears in the shell
`$` completion, and `process.env.API_TOKEN` is typed as a `string` in an
inline script. It never sees the values.

## TypeScript scripts

The collector takes a `script` field - a TypeScript/JavaScript module
source - plus a `timeout`. The runner exposes a `globalThis.context`
runtime global (`context.config`, `context.check`, `context.system`,
`context.environment`) and otherwise gives you the full Node/Bun stdlib.

### Example - load average via `node:os`

```ts
import { loadavg } from "node:os";
import { defineHealthCheck } from "@checkstack/sdk/healthcheck";

const load = loadavg()[0];
export default defineHealthCheck({
  success: load < 0.60,
  message: `1m load average is ${load.toFixed(2)}`,
  value: load,
});
```

That `import { loadavg } from "node:os"` works because the user
script is written to a temp `.mjs` file and executed by Bun as a
real ESM module - there's no eval, no `Function` constructor, no
Web Worker; it's an actual subprocess that can do everything a
standalone Bun script can.

`defineHealthCheck` from the `@checkstack/sdk/healthcheck`
subpath of the published [`@checkstack/sdk`](/checkstack/developer-guide/tooling/sdk/)
package is recommended but optional. It's a runtime identity
function - its only job is to assert at the type level that you
return a valid `HealthCheckScriptResult`, so the editor catches
mistakes like `{ success: "yes" }` before the script ever runs.

### Run context (`context.check`, `context.system`, `context.environment`)

Alongside `context.config`, `globalThis.context` exposes the run
context describing which check, system, and environment the run is for:

- `context.check`: `{ id: string; name: string; intervalSeconds: number }`
  - `name` falls back to the id when no display name is set.
- `context.system`: `{ id: string; name: string; metadata: Record<string, unknown> }`
  - `name` falls back to the id when no display name is set. `metadata`
    holds the system's custom fields with their original keys, so you read
    `context.system.metadata.baseUrl` directly. Narrow each value before
    use: they are arbitrary JSON.
- `context.environment`: `{ id: string; name: string; fields: Record<string, unknown> }`
  - Present only when the run resolved an environment. `fields` holds the
    environment's custom metadata with the original (non-normalized) keys, so
    you read `context.environment.fields.baseUrl` directly. When the run has
    no environment, `context.environment` is `undefined`.

The inline-script editor types these, so they autocomplete.

```ts
import { defineHealthCheck } from "@checkstack/sdk/healthcheck";

const baseUrl = context.environment?.fields.baseUrl ?? "http://localhost";
export default defineHealthCheck({
  success: true,
  message: `${context.system.name} (${context.environment?.name ?? "no env"}) at ${baseUrl}`,
});
```

### Result shape

`export default` whatever shape fits - the runner normalizes it:

| Returned value                                           | Treated as                                                |
| -------------------------------------------------------- | --------------------------------------------------------- |
| `{ success: true, message?: string, value?: number }`    | The literal result (`value` feeds the metric chart).      |
| `true` / `false`                                         | `success` of that boolean.                                |
| `number`                                                 | `success: true`, with `value` set to that number.         |
| `undefined` (or no `export default`)                     | `success: true`.                                          |
| _(throws)_                                               | `success: false`, error message comes from the throw.     |

`success: false` and a throw fail the run with your message before any
rule is checked. With `success: true` the rules grade the result. The
inline collector records these assertable fields:

| Field | Kind | Meaning |
| --- | --- | --- |
| `success` | boolean | Your returned verdict. |
| `message` | text | Your returned message, or the script's stdout when you return none. |
| `value` | number | Your returned number. A non-number `value` is ignored. |
| `executionTimeMs` | duration (ms) | How long the script ran. |
| `timedOut` | boolean | `true` when the script ran past `timeout`. |

You can also `export default async (context) => ...` if you want a
function form - the runner awaits the call with the context object.

### Script styles: legacy `return` vs ESM `export default`

The runner accepts two script shapes, picked automatically from your
source:

- **Legacy IIFE style** - no `import` or `export` at the top level. The
  runner wraps your source in an async IIFE whose return value becomes
  the default export, so a bare top-level `return { success: ... }`
  works. Top-level `await` is legal here too (the wrapper is async).

  ```ts
  // Legacy - still valid
  const load = (await import("node:os")).loadavg()[0];
  return { success: load < 0.60, message: `load ${load.toFixed(2)}` };
  ```

- **ESM style** - your source has any `import` or `export` at the top
  level. The runner uses it verbatim as a real ES module, so you signal
  the result with `export default` instead of `return`. Top-level
  `await` is legal here as well.

  ```ts
  import { loadavg } from "node:os";
  const load = loadavg()[0];
  export default { success: load < 0.60, message: `load ${load.toFixed(2)}` };
  ```

> [!WARNING]
> You **cannot mix** the two styles. Once your script contains any
> `import` or `export` statement, the runner treats it as an ES module
> and a top-level `return` throws
> `Top-level return cannot be used inside an ECMAScript module`. If you
> `import { defineHealthCheck } from "@checkstack/sdk/healthcheck"`,
> finish with `export default defineHealthCheck({ ... })`, not
> `return defineHealthCheck({ ... })`.

The ESM style is recommended for new scripts - it is what the editor
starter seeds, what `defineHealthCheck` is designed for, and what lets
the editor type-check the return shape. The legacy style is kept only
for backwards compatibility with scripts written for the older
inline-script collector.

### Editor support

The configuration UI uses a VS Code-powered code editor with full TypeScript IntelliSense:

- The real upstream `@types/node` and `bun-types` declaration files
  are mounted as a virtual filesystem (lazy-loaded as a separate JS
  chunk when you open the editor), so `loadavg`, `readFile`, `spawn`,
  the `Bun` global, `process.env`, etc. all autocomplete and check.
- `context.config` is typed from the collector's own JSON Schema, so
  the fields you've added to the configuration are autocompletable
  from inside the script. `context.check` and `context.system` are
  typed too, so the run-context fields autocomplete as well.
- The `@checkstack/sdk/healthcheck` module exposes `defineHealthCheck`
  and the `HealthCheckScriptResult` interface - when you write
  `export default defineHealthCheck({ ... })`, the editor type-checks the
  object literal against the expected shape and flags mistakes inline.
- DOM types (`AudioContext`, `Canvas`, ...) are deliberately excluded
  to keep the suggestion list focused on the backend surface.
- `process.env` is typed with the secret env names you mapped in
  `secretEnv`, so `process.env.API_TOKEN` autocompletes as a `string`.
- When you open an empty script field, the editor is pre-seeded with a
  runnable starter. **Start from a template...** next to the language
  picker replaces the script with another starter: for inline scripts
  **Return success**, **Fetch a URL and check JSON** and **Read a value**;
  for shell scripts **Check an exit code**, **Fetch a URL** (with
  `curl -f`) and **Read a value**. When it replaces a script you wrote, an
  **Undo** link below the menu brings your script back until you edit the
  new one. The field's explanation (how to return a result, what
  is available) is folded under **How scripts work** below its label.
- The expand icon in the editor's top-right corner opens the same editor
  in a large full-screen overlay (with identical IntelliSense and
  completions) so you can comfortably edit longer scripts. Edits made in
  the overlay sync back to the inline editor.

For shell scripts, the editor offers env-var autocomplete: typing `$`
or `${` brings up, in this order, your own `env` vars, your `secretEnv`
names, the reserved `CHECKSTACK_*` run-context vars and the
platform-forwarded vars (`PATH`, `HOME`, `TZ`, ...). The integration
shell editor extends its list with the event-injected vars (`EVENT_ID`,
`DELIVERY_ID`, `PAYLOAD_*` flattened from the event payload).

### Test a script in the editor

**Test now** in the health check editor's test panel runs the whole draft
once, script included, with the real context of the system and environment
you pick under **Test as**. It shows:

- **Check completed** when the script ran (a non-zero shell exit code is
  a completed run), **TypeScript script failed: `<message>`** when an inline
  script returned `success: false`, threw or did not compile (the run is
  failed, as a real run records it), or **Could not run** with the reason
  when it could not complete (crash or timeout);
- the fields a real run records (`exitCode`, `success`, `message`, `value`,
  `executionTimeMs`, `timedOut`), graded by your current rules;
- stdout and stderr as separate sections, and the duration.

The item's environment variables, working directory and secret environment
variables are applied as in a real run. Click a value in the result to add a
rule for it. See
[Test scripts in the editor](/checkstack/user-guide/guides/test-scripts-in-the-ui/#test-a-health-check-script)
for the full walkthrough.

### Logging

Anything you write to stdout (`console.log`, `console.info`, ...) is
captured and surfaced as the run's message when your script doesn't
return an explicit `message`. stderr is also captured but reserved
for the runner's result marker - your `console.error` calls survive
the parse and are propagated.

## Concurrency and cleanup

Both collectors are safe to run in parallel against the same
satellite. Each invocation:

- Spawns its own subprocess (`sh -c` for shell, `bun runner.mjs` for
  inline) with its own stdout/stderr pipes.
- For inline scripts only: gets its own temp directory created via
  `mkdtemp` (POSIX-guaranteed unique), so two parallel runs can
  never read each other's `user.mjs`.
- Tags its result with a UUID-based marker, so even if a user script
  happens to write the literal text of another invocation's marker
  to stderr, parsing stays unambiguous.

Cleanup is in `finally` - the temp directory is removed and any
subprocess is killed, on success, on throw, and on timeout. The
internal timeout handle is cleared explicitly so a fast script
doesn't leak an event-loop timer past return.

## Security model

Script and shell health checks run inside a layered OS-level sandbox
that is **enabled by default**. The hardening lives in the shared
script runners, so it applies on whichever pod or satellite claims the
run, and what it can enforce depends on the host's capabilities. What
it always guarantees:

- Only the whitelisted env vars (see above) are forwarded, so secrets
  from the parent process are not visible to the script.
- Forbidden env keys supplied by a check/action (`LD_PRELOAD`,
  `LD_LIBRARY_PATH`, `DYLD_*`, `NODE_OPTIONS`, `BUN_INSTALL`,
  `BUN_CONFIG_*`, and a caller `PATH` override) are dropped before the
  child starts. The curated safe `PATH` is still forwarded.
- Captured output is capped (5 MiB by default) and flagged when
  truncated.
- The user's `import` statements load files from the satellite's
  module graph; they do not load anything from the network unless the
  script itself calls `fetch`.

On a capable Linux host (with `prlimit` available, running as root) the
run is additionally capped on CPU time, address space, open files,
process count, and single-file write size via `setrlimit`, and can be
dropped to a dedicated low-privilege UID. On hosts that lack those
primitives (macOS, restricted containers, non-root), those strong
layers degrade to the portable subset above and are reported per run
rather than silently assumed.

When a namespace wrapper (`bwrap` or `nsjail`) is installed, two more
layers become available:

- **Filesystem isolation.** `filesystem.mode: "scratch-only"` confines
  the script to its per-run scratch directory (writable) over a
  read-only minimal base system; `"scratch-plus-ro"` additionally
  read-only binds the managed `node_modules` tree so package imports
  still resolve. The language interpreter is bound in automatically, and
  `$TMPDIR` is pinned to the in-namespace `/tmp`.
- **Network egress control.** `network.mode: "deny"` drops the script
  into a fresh network namespace with loopback only - no outbound
  egress at all, covering `fetch`, raw sockets, and DNS at the kernel
  level. A fresh namespace is routeless, so "no egress" is the default
  and any wrapper (`bwrap` or `nsjail`) delivers `deny`.
  `network.mode: "allowlist"` permits only the listed IPv4/IPv6 CIDRs
  (v1 is IP/CIDR only; resolve domains yourself or front them with an
  egress proxy). Because a fresh namespace is routeless, `allowlist`
  additionally plumbs real egress into it - either a privileged `nsjail`
  macvlan uplink, or a rootless `slirp4netns` userspace stack on
  unprivileged hosts - so the allowed destinations are actually
  reachable, then filters with nftables. When
  `denyLinkLocalAndMetadata` is on (the default) the
  link-local and cloud-metadata ranges (`169.254.0.0/16`, `fe80::/10`,
  `fc00::/7`) are always blocked, so a script cannot reach
  `169.254.169.254` to exfiltrate instance credentials.

  Reachability matters: `allowlist` and the always-on metadata block
  only engage when real egress can be plumbed, by one of two paths.

  - **Privileged macvlan** (`nsjail` running as root + a usable host
    interface): the macvlan interface comes up unaddressed and has no
    route, so a static address triple is required or the allowlist would
    blackhole the allowed destinations. Supply it explicitly with the
    `CHECKSTACK_SANDBOX_MACVLAN_IP`, `CHECKSTACK_SANDBOX_MACVLAN_NM`, and
    `CHECKSTACK_SANDBOX_MACVLAN_GW` environment variables (deriving a
    free address and the default gateway from the host automatically is a
    collision/TOCTOU footgun, so it is taken from the operator).
  - **Rootless slirp4netns** (`bwrap` + unprivileged user namespaces +
    `slirp4netns` on PATH): a userspace TCP/IP stack with deterministic
    built-in addressing - no root, no host interface, and no operator
    configuration needed. The platform loads the nftables filter
    fail-closed (default-drop before the device comes up), so there is no
    unfiltered window. This is the common rootless-container case.

  The privileged path is preferred when available, then the rootless
  path. On a host that can deliver NEITHER (user namespaces disabled, no
  wrapper, or non-Linux), `allowlist` and the metadata block do **not**
  engage a routeless namespace - that would blackhole all traffic,
  including the allowed destinations. Instead they keep the host network
  and the gap is reported per run. `deny` (loopback-only) always works
  wherever a namespace can be created.

The filesystem and network layers compose into a single wrapper
invocation: enabling network confinement makes the same wrapper take a
fresh network namespace instead of sharing the host's, so the two
layers never fight. On a host without a namespace wrapper (or on macOS),
both layers degrade to "off" and the gap is reported per run. The
reported `enforced.network` flag always reflects reality - it is never
true when egress is actually severed or unfiltered.

> [!IMPORTANT]
> The shipped default profile is **secure by default**: egress is DENIED
> (network `allowlist` with an empty allow list) until an operator
> allowlists the destinations a script may reach, and the always-on
> metadata/link-local block closes SSRF-to-metadata exfil. A script that
> calls an external HTTP API will not reach it until that destination is
> allowlisted in the global default.

### Global-only policy and opt-out

The sandbox policy is **global, not per item**. There is no per-check or
per-action `sandbox` field: a check or automation author cannot weaken
or disable the sandbox on their own item. The whole sandbox is enabled
by default (generous CPU/memory headroom, filesystem confined to a
per-run scratch dir plus read-only managed packages, egress denied, and
a privilege drop when a dedicated low-privilege UID is configured).
Configure the dedicated target with `CHECKSTACK_SANDBOX_UID` /
`CHECKSTACK_SANDBOX_GID`; without it the privilege layer degrades to
`inherit` and is reported per run.

The policy is read at run time from a durable, cluster-wide setting
stored in the shared database (not a per-pod value), so it reads the
same on every pod. To change it for the whole install, store a policy
under the global sandbox default - for example `{ enabled: false }` to
opt the entire deployment out, or an egress allowlist that every script
may use:

```ts
// Global sandbox default (cluster-wide), e.g. to allow specific egress:
{
  network: {
    mode: "allowlist",
    allow: ["10.0.0.0/8", "2001:db8::/32"],
  },
}
```

If no policy provider is available at run time the runner **fails
closed** to the most restrictive safe policy (egress denied, scratch
filesystem with read-only packages, privilege drop) rather than running
unsandboxed.

A script the sandbox refuses never starts. The item then fails as a run that
could not complete, with the sandbox's reason, whatever rules it has. What the
sandbox could not enforce is written to the log of the server or satellite,
once and again only when it changes.

For the full layered model, the per-layer configuration reference, and
the cross-platform enforcement matrix, see the
[script sandbox developer reference](/checkstack/developer-guide/security/script-sandbox/).

## Working with existing checks

The shell collector was migrated from a `{ command, args }` shape to
a single `script` field at platform version 2. Existing checks are
auto-migrated on load - your old command + args are joined into one
script string with POSIX single-quote escaping, so the behavior is
preserved verbatim. You can edit the resulting script to take
advantage of the new shell features (pipes, conditionals, ...) any
time.
