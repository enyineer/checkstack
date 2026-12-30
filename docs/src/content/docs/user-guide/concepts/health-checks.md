---
title: Health checks
description: Probes that run on a schedule, return a state, and produce metrics. Strategies define the transport; collectors gather domain-specific data.
---

A health check is a scheduled probe that asks "is this system OK right now?" Health checks are the source of every healthy or unhealthy reading you see in the UI, every long-term availability chart, and the problems a failing check opens: a check that turns degraded or unhealthy opens a [problem](/checkstack/user-guide/concepts/problems/), which closes once the check stayed healthy for its [recovery time](#problems-and-recovery-time). This page covers the everyday concepts; for authoring custom checks see the [Developer Guide](/checkstack/developer-guide/backend/healthchecks/strategies/).

## The basics

A health check is made of:

- A **strategy** that defines how to connect to the target (HTTP, SSH, PostgreSQL, Redis, DNS, Ping, TCP, TLS, Container, ...). To watch a Docker or Podman container that exposes no service of its own, see [Monitor containers](/checkstack/user-guide/guides/monitor-containers/). To watch a scheduled job that no one can probe, use a **Push** check and see [Monitor cron jobs and scheduled tasks](/checkstack/user-guide/guides/monitor-cron-jobs/).
- A **configuration** that tells the strategy where and how to connect (URL, port, query, credentials).
- An **interval** in seconds. Every interval the platform runs the check on every system it is attached to.
- A set of **systems** it runs against. The same check definition can be reused for many systems; in the UI you assign it to systems individually, by group, or via templates.

> [!TIP]
> When a connection field is sensitive (password, private key, token), the strategy marks it as a secret. Checkstack encrypts it at rest using your `ENCRYPTION_MASTER_KEY` and masks it in the UI. See [Secret encryption](/checkstack/user-guide/reference/secret-encryption/).

## Assignments

A check configuration on its own does nothing. It starts running only once you
**assign** it to a system. An **assignment** is the link row between one check
configuration and one system, and creating it is what schedules the check:
until a check is assigned, the scheduler has nothing to fire.

The assignment is also where per-system behavior lives. Two systems can share
the same check configuration while each tunes its own copy. An assignment
carries:

- **State thresholds** for this system: how many failures flip it to degraded
  or unhealthy (see [Results, states, and thresholds](#results-states-and-thresholds)).
- **Retention** overrides for how long this system's runs are kept.
- **Anomaly detection** toggles for this system's metrics.
- The **per-environment fan-out** (**Environments** under **Where it runs**): which environments
  the check runs against on this system.

### Check defaults and per-system overrides

A check that several systems share carries **check-level defaults** for the
assignment settings: thresholds, recovery time, locations (the core and
satellites), environments, notifications and retention. Every assigned system
follows them, so you tune a shared check once instead of per system:

- A new assignment follows the defaults for every setting you do not set on it.
- Setting a value on one system makes it an **override**: that system keeps its
  own value when the defaults change.
- Changing a default updates every system that still follows it, right away.
  Systems with an override keep theirs.
- Resetting an override returns that system to the check's default.

A check without defaults behaves as before: each setting falls back to the
platform default. In GitOps, set `assignmentDefaults` on the `Healthcheck` and
leave a field out of a system's `healthchecks` entry to follow the default, see
the [GitOps kind reference](/checkstack/user-guide/reference/gitops-kinds/).
The assistant uses the same model: it puts shared settings in
`assignmentDefaults` and passes `inherit` to `associateSystem` to choose which
settings follow the defaults.

```yaml
apiVersion: checkstack.dev/v1
kind: Healthcheck
metadata:
  name: payments-http
spec:
  strategy: healthcheck-http.http
  intervalSeconds: 60
  config:
    url: https://payments.example.com/health
  assignmentDefaults:
    recoverySeconds: 300
    stateThresholds:
      mode: consecutive
      degraded: { minFailureCount: 3 }
      unhealthy: { minFailureCount: 6 }
```

> [!IMPORTANT]
> You do **not** clone a system per environment to monitor staging and
> production. One system attaches to many [Environments](/checkstack/user-guide/concepts/environments/),
> and a single assignment fans out into one run per environment. See
> [Per-environment fan-out](/checkstack/user-guide/concepts/environments/#per-environment-fan-out).

You manage assignments in the health check editor's **Where it runs**
section: open a check from the Health checks list and the section lists every
system it runs on, with the settings each system overrides. **Add a system**
assigns the check to another system; select a row to override its settings in
a side panel. From the system side, the system page's **Checks** tab lists the
checks assigned to it, and **New health check** in its header menu starts a new
one. On the Systems page in **Configure** mode, each system row offers a **View
health checks** action that opens the Health checks list pre-filtered to that
system - it is a wayfinding link, not a separate management surface. To assign
a check to a system you need manage access to the system and read access to the
check configuration (globally, or through a team grant on the configuration);
editing an existing assignment only needs the system access. The hands-on
[Set up your first health check](/checkstack/user-guide/guides/first-health-check/)
walks through creating one.

## The health check editor

Creating a check (`/health-checks/new`) and editing one
(`/health-checks/<configId>`) open the same editor: one page with one **Save**.
Nothing is written until you save, and Save writes everything you changed: the
check, every system you added, changed or removed, and every plugin section
(for example **Anomaly defaults**).

| Section | What you set there |
|---------|--------------------|
| **What to check** | The type (pick a chip, or **More types** for the full list), then only the fields you must fill (for a website, the URL), the check items and the name (it follows the target until you type one). Every optional setting of the type and of each check item is under one **More options**, grouped by **Check settings** and check item. Collapsed, it names what you changed, and it opens by itself when a value differs from its default. **Add another check item** looks at one more thing. A type whose connection is the check (a port, a TLS certificate, a database) works without a check item; any other type asks for one before you can create it. A type's starting point can add check items and rules; **Undo** brings the previous draft back. The type is fixed once the check exists. |
| **Rules** | When a run passes, per check item. See [Rules](#rules-when-does-a-run-pass). |
| **Where it runs** | The systems the check runs on, the locations and environments **For all systems**, and how often it runs, with the runs a day that adds up to. Select a system to override a setting for it alone (**Use check default** or **Override**). |
| **Alerting** | How many failed runs change the state, the recovery time and who is notified. Notifications follow the **Platform defaults** until you override them. |
| **More** | How long run data is kept, who owns the check (the owning team on create; **Manage access** once it exists) and sections other plugins add. |

The editor opens the sections that matter: a new check starts with **What to
check**; an existing one also opens every section that holds a non-default
value. Collapsed sections show a one-line summary. From 1440 px wide a section
index beside the page marks the section you are reading; clicking an entry
opens that section and scrolls to it. A link to a section
(`/health-checks/<configId>#hc-section-more`) opens it the same way.

The footer sums up what Save will do, including the runs a day over every
system's environments and locations and what each added or changed system sets
for itself. Save is never grayed out for a problem in the draft: pressing it
lists every problem, each a link to the field to fix. A rule you just added
counts as a problem only once you leave it or press Save or Test. On a new
check Save reads **Create health check**. A check without a system is saved but
does not run: once the rest is filled in, the footer says so and leads you to
the system picker. On an existing check with nothing changed it reads **No
changes**. When a part fails (for example one system's
settings), the others are saved, the footer shows which part failed and
**Try again** saves only what is left. Trying again never creates a second check.
`Ctrl`/`Cmd` + `S` saves. Leaving with unsaved changes asks first, whether you
close the tab or follow a link in the app, on a new check as soon as you pick
a type.

**Pause** and **Resume** in the header apply right away, not with Save, and
neither asks first: the other button undoes it. Pausing closes the open
problems of the check, because nothing can report their recovery anymore. If the check still fails
after you resume it, a new problem opens. A paused check also offers
**Resume** in its banner.

The page is read-only where you cannot change it: a check managed in Git shows
a banner and reads as-is, a system managed in Git reads as-is in its row, and a
user who manages only some of the check's systems changes only those systems'
settings.

### Who can see and change a check

A health check follows the systems it is assigned to. A team role on **any** assigned system lets the team see the check and its assignments (a Viewer only sees the rows of systems they can read). A Responder pauses, resumes and runs the check, and an Editor changes it. A check assigned to several systems needs the role on **every** one of them for changes, so one team cannot change a check that also covers a system it does not run. A check assigned only to **Private** systems is hidden from callers without a team role. See [Teams and access](/checkstack/user-guide/concepts/teams-and-access/#attached-things-follow-the-system).

## Check types and check items

You may see two related terms in the UI: strategies and collectors.

- A **strategy** establishes a transport-level connection. The SSH strategy gets you a shell on a host; the PostgreSQL strategy opens a SQL session; the HTTP strategy makes an HTTP request.
- A **collector** runs on top of a strategy's connection and produces a specific kind of data. An SSH strategy can host CPU, memory, and disk collectors that each run their own commands and parse the output.

For most checks you only ever see strategies. Collectors come into play when a single transport (typically SSH) is used to gather many independent metrics. You configure which collectors run on the same form as the strategy.

> [!NOTE]
> Strategies and collectors are both implemented as plugins. If you do not see the strategy you need (for example, gRPC or RCON), check **Settings > Platform > Plugins** for an off-the-shelf plugin before writing a custom one.

### Addresses a check cannot reach

Every check that connects over the network refuses the cloud-metadata and link-local addresses, on the core and on a satellite. Which ranges it refuses depends on the check:

| Checks | Refused |
| --- | --- |
| TCP, TLS, gRPC, SSH, Redis, MySQL, PostgreSQL, SNMP, DNS name servers, Jenkins, container runtimes over `http(s)` | `169.254.0.0/16`, `fe80::/10`, and the IPv6 metadata addresses `fd00:ec2::254` and `fd20:ce::254` |
| HTTP, Kubernetes, RCON, and the mail, directory, messaging and WebSocket checks | `169.254.0.0/16`, `fe80::/10` and all of `fc00::/7` |

The first group leaves out a refused address when a name has others. The second group refuses the whole name. Both connect to the checked address, while TLS still verifies the configured name. Private IPv4 (RFC1918) and loopback addresses stay allowed, and unix sockets are not affected.

A DNS name server on port 53 is not restricted, so a node-local DNS cache or a cloud resolver such as `169.254.169.253` works.

> [!IMPORTANT]
> A check whose target is only a link-local address fails with a "Refusing to connect" error. A check cannot be told apart from a read of the cloud metadata service there.

For the HTTP check in particular:

When the HTTP strategy runs on the core (rather than on a satellite), it applies the same secure-by-default egress guard. It resolves the target host to its IP and refuses to connect to the cloud-metadata and link-local ranges (`169.254.0.0/16`, the IPv6 link-local and unique-local ranges that cover `fd00:ec2::254`, and similar), so a check cannot be pointed at `http://169.254.169.254/...` to read instance credentials. IPv6 spellings of a blocked IPv4 address (an IPv4-mapped `::ffff:a9fe:a9fe`, a NAT64 `64:ff9b::a9fe:a9fe`, 6to4, and similar) are recognized and blocked too.

Redirects are still followed (up to 20 hops, with the same method and credential rules as a browser), but every hop's host is re-validated against the same denylist, so a target that answers with a redirect to the metadata address fails the check instead of reaching it. Behind a configured proxy, the proxy follows and resolves each hop itself.

> [!NOTE]
> HTTP health checks keep using the native HTTP client (for HTTP/2 support and accurate timings), which resolves the name again after the guard has validated it. A narrow DNS-rebind window therefore remains for health checks only (a name that resolves to an allowed address at validation and a denied one a moment later). Direct denied addresses, names that resolve to a denied range, and redirect-based pivots are all blocked. Other outbound requests (webhook automations, telemetry pulls, the AI URL probe) pin the connection to the validated address and do not have this window.

Internal and private-network targets (RFC1918, your own VPC) remain allowed by default, because probing internal services is a normal monitoring job. Operators who want to block additional ranges can list extra CIDRs in the HTTP strategy config's `egressDenyCidrs`; those are added on top of the always-on metadata/link-local block.

### Routing HTTP checks through a proxy

Networks that require an outbound HTTP proxy - a filtering proxy for staff and
student traffic, an audited egress gateway - can point a check at it. Set
**Proxy URL** in the HTTP strategy config, plus a username and password if the
proxy authenticates:

```text
http://proxy.internal:3128
```

#### Proxy credentials

The proxy password is a **secret field**: encrypted at rest, redacted in the UI,
and delivered to a satellite just in time for each run rather than persisted
there. It also accepts a stored-secret reference, so the value need not be typed
into the check at all:

```text
${{ secrets.PROXY_PASSWORD }}
```

The proxy **URL** is templatable, so `{{ environment.proxyUrl }}` lets one check
use a different proxy per environment.

> [!IMPORTANT]
> The password is deliberately NOT `{{ }}`-templatable. Secret fields and
> template fields are resolved in separate ordered passes, and marking a field
> both is rejected when the plugin loads. The practical consequence: you can
> point at a different proxy per environment, but every environment shares the
> same proxy credential. If you need genuinely different credentials per
> environment, use separate checks.

An empty rendered proxy URL - for example `{{ environment.proxyUrl }}` in an
environment that has no such field - means **no proxy**, and the check connects
directly with the target guarded as usual. Bear that in mind when templating a
proxy that is meant to be mandatory: a missing environment field degrades to a
direct connection rather than to an error.

Checking a service through the same proxy your users go through is a genuine
monitoring signal: it tells you whether the proxy itself is healthy, not just
the destination.

> [!IMPORTANT]
> A configured proxy becomes the **egress policy boundary** for that check. The
> egress denylist above is applied to the **proxy** host, because that is the
> only host Checkstack connects to, and the target host is resolved by the proxy
> rather than by Checkstack. That is deliberate: a filtering proxy is often the
> only thing that can resolve the target at all (split-horizon or internal-only
> DNS), so pre-resolving it locally would reject valid checks while proving
> nothing about the real egress path. Point checks only at proxies you trust.

A proxy that answers with an error is a **completed** request, not a failed one.
A `407 Proxy Authentication Required` or `502 Bad Gateway` is reported as a
normal `statusCode` you can write an assertion against - only a failure to reach
the proxy at all counts as a transport failure. Connection and TLS timings are
omitted for proxied checks, since the direct-connection probe that measures them
would time a path the request never takes.

### Verifying SSH and database servers

The SSH, PostgreSQL, and MySQL strategies connect without verifying the server's identity unless you opt in. Every option below is off by default, so existing checks keep working unchanged.

- **SSH host key pinning.** Set `hostKeyFingerprint` to the server's fingerprint, as printed by `ssh-keygen -lf` (for example `SHA256:...`; an MD5 hex fingerprint such as `MD5:aa:bb:...` also works). When set, the check fails with a host-key verification error if the server presents any other key. Get the value from the server itself or from a trusted `known_hosts` entry:

  ```bash
  ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
  ```

- **PostgreSQL TLS verification.** With `ssl` on, enable `sslRejectUnauthorized` to reject self-signed or untrusted certificates. Paste a PEM bundle into `sslCa` when the server uses a private CA.
- **MySQL TLS.** The MySQL strategy has the same three options: `ssl`, `sslRejectUnauthorized`, and `sslCa`. With `ssl` off (the default) the connection is plain, as before.

A host-key or certificate mismatch is a transport failure: the probe could not establish a trusted connection, so the run is unhealthy before any assertion is evaluated.

The check **timeout** also bounds the work on the server. PostgreSQL sets a server-side `statement_timeout` equal to the check timeout. A connection pooler such as PgBouncer refuses that setting by default; the check then connects without it and only stops waiting itself. MySQL has a per-query timeout equal to the check timeout. When a query or a run hits its timeout, the MySQL connection is dropped, and when a run hits its timeout, the SSH session or PostgreSQL connection is closed instead of being left running. SSH command output is capped at 1 MiB each for stdout and stderr; anything beyond that is dropped and a `[output truncated ...]` marker is appended, while the exit code is still reported.

## Scheduling

The platform schedules each check independently. A check with `intervalSeconds: 60` runs once per minute on every system it is attached to. There is no fancy distributed cron: the backend keeps an internal scheduler that fires queue jobs at the right time.

If you need a check to run from another network, attach **satellites** to it. Each satellite executes the check on its side and ships results back. You can also keep running the check locally at the same time (**Local (the Checkstack server)** under **Where it runs > Locations**; `includeLocal` in GitOps). See [Satellites](/checkstack/user-guide/concepts/satellites/).

A check also **fans out into one run per environment** the system belongs to, so a single check covers staging and production without duplication. You pick the environment set (All / Only these / None) under **Where it runs > Environments**, for all systems or per system, and each run is stored with its own `environmentId`. See [Environments](/checkstack/user-guide/concepts/environments/) for the fan-out model and run identity.

> [!TIP]
> Picking the right interval is a trade-off. Faster checks catch incidents sooner; slower checks generate less load and noise. 30 to 60 seconds is a good default. For checks that are expensive (large SQL queries, slow third-party APIs) consider 5 minutes or more.

## Results, states, and thresholds

Every run of a check produces a result. The platform reduces each result to one of three **states**:

- **healthy**: the check is operating normally.
- **degraded**: the check is producing partial or warning-level output.
- **unhealthy**: the check is failing.

A single failed run does not immediately mark a system unhealthy. Checkstack uses **state thresholds** to debounce noisy probes. The defaults work for most setups:

| State | Default rule |
|-------|---------------|
| degraded | Becomes degraded after 2 consecutive failures. |
| unhealthy | Becomes unhealthy after 5 consecutive failures. |
| healthy | Becomes healthy again with the first passing run. |

A [Push check](/checkstack/user-guide/guides/monitor-cron-jobs/) is unhealthy after the **first** failed or missed run, because its next run may be a day away. Set thresholds of your own to wait for more.

You can override thresholds per (system, check) pair if a specific assignment is more or less sensitive than the default. A "window-based" threshold mode is also available, for cases where you want to react to "X failures in the last N runs" rather than "X consecutive failures". A count that can never be reached (more failures than the window holds, or more than 10,000 in a row) is refused when you save.

Only what is checked now counts. When a system leaves an environment, or a satellite is no longer assigned, its last result stops speaking for the system. A check that runs only on satellites becomes **degraded** while none of them is online, because nobody can say how its target is. A check whose collector or strategy plugin is not installed fails with a message that names what is missing.

### Degraded is a warning, never an outage

Each assertion rule has a severity. When the only rules that fail are `degraded` rules, the run is **degraded**, not unhealthy, and it stays degraded however often it repeats: only unhealthy runs count toward the unhealthy threshold. Everywhere a status travels it keeps that meaning:

| Surface | degraded | unhealthy |
|---------|----------|-----------|
| System health | degraded (worst status wins) | unhealthy |
| Problem severity | warning | critical |
| Notification importance | warning | critical |
| Status page | Degraded | Major outage |
| Triage | warn | error |

A **transport failure** (the probe could not complete: timeout, connection refused, DNS, TLS) is always unhealthy, because no rule could be checked.

### Problems and recovery time

When a check becomes degraded or unhealthy on a system, Checkstack opens a [problem](/checkstack/user-guide/concepts/problems/): one per check, system and environment. A run without an environment (a system that has none, or an assignment that opted out of fan-out) gets its own problem; the system's worst-of rollup never opens one. Every notification about the failure links to the problem's page, which shows the failing run, each collector's error and failed assertions, then (when it opened) next to now.

The **recovery time** decides when the problem is over. When the check passes again the problem is recovering; it closes, and followers get one "recovered" message, once the check stayed healthy for the recovery time. A failure inside that time continues the same problem and sends nothing, so a flaky check does not page you on every flip.

| Recovery time | Value |
|---------------|-------|
| Automatic (default) | Twice the check interval, between 2 and 30 minutes. A check every minute closes 2 minutes after it passes again; a check every 5 minutes after 10. |
| Custom | 1 minute to 24 hours. |

Set it for all systems under **Alerting > Recovery time** in the health check editor (or for one system in its row under **Where it runs**), with `recoverySeconds` in GitOps, or ask the assistant. A check that keeps failing and recovering within an hour is marked **Flapping**: you get one "flapping" message and then nothing until it stayed healthy (see [Problems](/checkstack/user-guide/concepts/problems/#how-a-problem-lives)).

> [!NOTE]
> Older releases had a "healthy after N successes" threshold that was never applied. Upgrading turns an assignment's N into a recovery time of N - 1 intervals (clamped to 1 minute .. 24 hours); the default N = 1 stays Automatic.

> [!IMPORTANT]
> Thresholds apply to state transitions, not to the underlying runs. Every run is still stored, so latency charts and detailed history are unaffected by debouncing.

## Anomaly detection

For numeric metrics inside a check's result (latency, error rate, queue depth, ...), Checkstack can flag anomalies even when the overall state is still "healthy". An anomaly is a metric reading that drifts outside its expected range based on recent history.

Anomalies generate their own notifications and show up on the system page's **Anomalies** tab and under **Monitors > Anomalies**, but they do not change a system's health state. They are designed to surface "this is weird, look at it" signals before they become outright failures.

> [!NOTE]
> Anomaly detection is enabled per check assignment. You will see an Anomaly detection card on the health-check configuration page if the strategy exposes metrics that support it.

## Assertion analytics

Assertions do not just pass or fail a single run; Checkstack tracks each
assertion over time so you can see how a specific check has been behaving.

- On any run in the history, the result's **Rules** panel lists every rule the
  run evaluated, each with a pass or fail marker and the expected value next to
  the actual value the probe saw. The failing value is highlighted in the
  captured response, so you can tell at a glance why a run went unhealthy.
- In a check's drawer, each collector leads with a **pass-rate tile** per
  assertion. The tile shows the recent pass rate and a small trend, and expands
  to a timeline of passes and failures per time bucket, so a flaky assertion is
  obvious even when the overall state looks fine.
- Editing an assertion starts a fresh history series (the old one stops
  collecting), so a rate you are looking at always reflects the assertion as it
  is configured now. A series whose assertion was later removed still shows,
  marked as no longer configured.

> [!NOTE]
> Checks executed by [satellites](/checkstack/user-guide/concepts/satellites/)
> now enforce assertions too. The core grades a satellite's reported result
> against the check's assertions, so a satellite run that fails an assertion is
> marked unhealthy just like a locally executed one.

## Test a draft before saving

**Test now** in the editor's test panel runs the draft once, against the system and environment you pick under **Test as**, from the location you pick (the core or an online satellite), and shows the result in the result viewer. The panel sits next to the sections from 1536 px wide and steps aside while you edit code. Narrower, **Test** in the footer opens it along the bottom of the page and runs the test at once. The panel stays below the footer, so you see a picked rule land. It starts at 40% of the window, taller on a short screen so the result always has room to read: drag its top edge (or focus the edge and use the arrow keys) to resize it, or maximize it to read a long result. The **Add rule** popover of a value near the bottom opens above the value. `Ctrl`/`Cmd` + `Enter` runs it. It is the one place to try a check, scripts included. Nothing is stored: no run, no capture, no state change, no notification. Use it to see the exact response a rule will be checked against before you save. A rule you have not finished yet (for example the empty rule **New group** starts with) does not block the test: the test runs without it and says which rule it skipped, so you can finish it by picking a value from the result.

- The draft is validated first, with every issue listed at once.
- Editing an existing check reuses its stored secrets, so masked fields still work. Every secret value is masked in the result.
- The panel grades the sample with your rules as they are now, with the same grading a real run uses (`gradeCheckItem` in `@checkstack/healthcheck-common`), so the verdict, the rule list and the footer's **Last test** line always agree with what a run would record. What the check itself did is shown apart: **Check completed**, **`<check item>` failed** with its message when a check item failed on its own (a TypeScript script that returned `success: false`, a script that does not compile), or **Could not run** with the transport stage it stopped at. Rules do not apply to a check item that failed.
- Picking a number from a response body or a script's output (a counter such as `uptime`) adds an equality rule with a note that such numbers rarely stay the same between runs; change it to a range if the value changes.
- You need permission to change the check you edit and to read the system you test against.
- Each user can test 10 times per minute, counted across every server of the instance. Past that the editor tells you how long to wait.
- The result is a sample, not a schema: a later run can return other values. Once you change the draft, the result is marked as from before your latest changes.

The assistant uses the same tool (`healthcheck.testNow`) to try a draft before it proposes it. It asks you first in approve mode. A draft that uses a stored secret, runs a script or changes a saved check always needs your yes, because a saved check can hold secrets.

## Run history and run detail

A saved check's page opens with a **Status** panel: the status on each system it runs on (per environment) with its last run and a link to that system's runs, the latest runs, and **All runs** (`/health-checks/<check>/runs`, every run of the check across its systems). It updates live, so the first run after you create it appears without a reload.

A check's run history (open a check on a system, **Runs** in its Status panel, or the **Runs** tab) lists every run newest first, named by check and system (never by id). Each row shows its result (Passed, Degraded, Failed, Could not complete or Rule error) and, for a run that did not pass, the sentence that says what failed, where and why, for example `Check out: status code 500, expected 200` or `Could not connect to orders-db:5432: connection refused`. Runs recorded by an older release read the same. A run without an environment shows no environment chip.

- **Filter** by result, by location (the core or a satellite) and by rule. The **Runs** tab of the Health checks page, which lists the runs of every check, also filters by health check and by system. Could not complete means the probe could not complete (connection refused, timeout, TLS handshake); Failed means the probe completed and a rule failed. Every filter, including the split between Failed and Could not complete and the rule filter, runs on the server, so the run count and every page show only matching runs. The rule filter offers the rules that failed in the loaded runs; a rule picked from a link stays selected even when it is not among them.
- When a check runs from more than one location, a **location x time strip** shows one row per location and one cell per run, so "only the Frankfurt satellite fails" is visible at a glance. A hollow cell is a run that could not complete. Click a cell to open that run.
- **Keyboard**: `j` / `k` (or the arrow keys) move through runs, `x` marks a run to compare against, `d` toggles the diff.

Opening a run shows its full result in the shared result viewer: the verdict and the sentence that explains it first, then the stage the probe reached, any check item that failed with its message, the rules with expected and actual values, the timing per phase with its total, and the captured response (body, headers, the TLS certificate chain, DNS records or the first SQL rows, depending on the check). Degraded results are amber everywhere.

### How a failed run explains itself

Every surface that explains a run (the headline, the run list, the rule filter and the assistant's run tools) uses the same words:

- **Each check item has its own name.** A check with several collectors of one type names each by what it watches: `GET https://api.example.com/health` for an HTTP request, `“Player <*> joined the game” pattern` for a log pattern, `A example.com` for a DNS lookup, the first comment or line of a script or query. Credentials and query strings are left out of a URL. Items that would still read alike are numbered (`Pattern occurrence #2`), so two tabs never share a name.
- **Rules are said in field labels**, never in raw result keys: `status code 404, expected 200`, `occurrences 1, expected less than 1`, `response time 812 ms, expected less than 500 ms`. A field the run did not report reads as missing.
- **Rules are grouped under their check item** when a check has more than one. Click the item's name or a rule to open that item's tab.
- **The headline** names the item and the deciding rule, adds how many other rules failed, and wraps instead of being cut off. A run that could not complete says what it could not do, at which address and why. In a multi-step check the headline names the step.
- The filter box over a result appears only for a large or nested result, not over a handful of fields.

A pattern-occurrence run also records the evidence: the pattern itself, the latest line it matched (recognized credentials such as API keys and tokens are redacted, at most 500 characters) and when that line arrived. Runs recorded before this evidence existed still open and are named from the pattern the check currently watches, so an old run reads by its real pattern rather than `Pattern occurrence #2`.

- **Compare with last good run** (or **Compare with marked run** for one you marked with `x`) says in one sentence how the two runs differ (result and total time), then lists changed values, headers and rules that flipped. The last healthy run is the one from the same location and environment.
- **Run again** runs the check once now with its saved configuration and shows the result next to the stored run. Nothing is stored; **Back to stored run** returns to it.

In the health check editor, **Test now** runs the draft once, without saving, and shows the result in the same viewer. Click a value to see the rule it would add (for example "Status code is 503") and add it to its check item's rules.

## Data retention

Raw check results add up quickly. Checkstack aggregates them on a tiered schedule so old data still fuels long-term charts without ballooning the database:

| Tier | Default retention |
|------|--------------------|
| Raw runs | 7 days |
| Hourly aggregates | 30 days |
| Daily aggregates | 365 days |

Response captures (the response body and headers a collector received, shown in the runs viewer) are kept with the runs they belong to: every failing run keeps its capture until the run itself is deleted, and for passing runs only the latest capture per check, system, environment and location is kept. Sensitive headers (authorization, API keys, tokens, secrets, signatures, cookies and sessions) are masked before they are stored, any secret of the check that appears in the response is masked too (for satellite runs as well as local ones), and bodies are capped at 64 KiB.

Configuration changes are kept separately: every create, edit, pause, resume, delete, assign and unassign of a health check is recorded with who made it (a user, an API application or `GitOps`) and, for edits, which fields changed. Secret values are never recorded. These entries appear in a system's recent changes and are kept for 90 days.

A run counter or uptime figure over a time range is the same before and after its runs were aggregated. Results of a check that is no longer assigned to a system are kept for the default times above and then removed.

The retention pipeline runs in the background and is configurable per health-check assignment. See [Retention and limits](/checkstack/user-guide/reference/) (full reference) and the [data management developer doc](/checkstack/developer-guide/backend/healthchecks/data-management/) for the internals.

## Script health checks

If none of the bundled strategies fit, the **script health check** lets you write the probe as a small piece of code. You provide the script, Checkstack runs it on the schedule you set, and the script returns a result the platform can grade. This is the escape hatch for one-off checks that do not warrant a full plugin.

See [Script health checks](/checkstack/user-guide/reference/script-health-checks/) for the runtime contract and security model.

## Log stream checks

Some checks do not probe a target at all. The **Log stream** strategy monitors logs you push to Checkstack: instead of connecting to a service each interval, it reads a [log stream's](/checkstack/user-guide/concepts/log-streams/) pre-aggregated per-minute metrics and emits one run per tick. You assert on windowed log-derived metrics such as `errorCount` over the window, the occurrence count of a specific message pattern, or `secondsSinceLastLog` to alert when a stream goes silent. Everything else on this page (states, thresholds, anomaly detection, assertion analytics, incidents, status pages) applies unchanged.

See [Log streams](/checkstack/user-guide/concepts/log-streams/) for how streams are ingested and [Ship logs to a stream](/checkstack/user-guide/guides/ship-logs/) to send your first logs.

## From collection to status

This is the pipeline a single check goes through, from the assignment down to a
per-environment status. The two decision points are the important part: a
**transport failure** short-circuits straight to `unhealthy` before any
assertion runs, while a **completed** collection is graded by its assertions.

```mermaid
flowchart TD
    HC["Health check assigned to a system"]
    HC --> FO["Fan out: one run per environment<br/>(production, staging, ...)"]
    FO --> RUN["Each environment runs independently"]

    subgraph perrun ["Per run"]
      direction TB
      RUN --> C["Collectors probe the target<br/>over the strategy's transport"]
      C --> T{"Did the transport complete?"}
      T -->|"No: timeout, refused, DNS, TLS"| U["unhealthy<br/>(short-circuits before assertions)"]
      T -->|"Yes: a result came back"| A{"Assertions on the result<br/>(status code, row count, exit code, ...)"}
      A -->|"Pass, or no assertions"| H["healthy / degraded"]
      A -->|"Fail"| U
    end

    H --> ROLL["Per-environment health + system rollup"]
    U --> ROLL
```

A result merely looking abnormal (an HTTP 404, a non-zero exit code, zero rows)
is a **completed** collection, not a transport failure. The collector records it
as a metric and the assertions decide whether that counts as healthy. Only the
probe failing to complete at all short-circuits to `unhealthy`. Each
environment's runs roll up into its own [per-environment health](/checkstack/user-guide/concepts/environments/#per-environment-health) plus the system-wide status.

A system's overall status is the **worst** status across all of its checks. One
unhealthy check makes the whole system unhealthy, regardless of how many other
checks are green. This same worst-wins rollup also folds in any **active
incident that overrides the system's health** - so a system with only green
checks can still read `degraded` or `unhealthy` because an operator forced it
via an incident, for a problem no automated check can see. See
[Override system health](/checkstack/user-guide/concepts/incidents/#override-system-health).
Every surface that shows a system's derived health (the health badge,
dashboards, the dependency map, status pages) reflects both inputs.

## Secrets in check configuration

Credential fields (passwords, tokens, private keys) are secret fields: the
value you type is moved into the platform's encrypted secret store on save,
and it is never sent back to the browser - reopening the editor shows a blank
input, and leaving it blank keeps the stored value. To replace a credential,
type the new value and save.

Instead of typing a value inline, you can reference a named secret from the
Secrets page with `${{ secrets.NAME }}` - useful when several checks share
one credential or when secrets are managed in Vault. References resolve at
run time; runs fail clearly when the referenced secret is missing.

Adding a new reference requires a role that lets you manage all health checks, or
the **Use secrets in configuration** permission. Without either, saving fails
with "You are not allowed to use the secret" and the name of the secret; references
that were already saved keep working. Secret values resolved for a run are
masked (`****`) in stored run results and error messages.

## Rules: when does a run pass

Each check item has its own rules, edited in the health check editor's **Rules** section. The top level reads **All of these must hold**: every rule and group there must pass. With no rules, a run is healthy as long as the check completes; **Use the recommended rules** adds the check item's default rules.

- **A rule** reads as a sentence: a field, a condition and a value, for example `Response time is less than 500 ms`. The conditions offered fit the field (numbers can be compared, text can contain or match a pattern, lists can include a value).
- **A group** combines rules: **All of these**, **Any of these** (at least one) or **None of these**. Groups hold rules only (one level), and can have a name. Inside **None of these**, a rule that holds is shown as **Matches (counts against)** and one that does not as **Does not match**, since a match is what fails the group.
- **Severity**: a failing rule makes the run **Failed** by default. Under a rule's **More** you can make it **Degraded** instead; a "Degraded" chip then shows on the row. A group has one severity for all its rules.
- **Optional**: under **More**, an optional rule is skipped when its field is missing from the result. Otherwise a missing field fails the rule.
- **Rules from before 1.0** keep comparing the way they did when you wrote them: a missing or `null` field counts as empty, and a list is compared as a whole. Under **More**, such a rule says so and offers **Use the current comparison**. Changing its field, path or condition does the same.
- **Compare as**: under **More**, compare the value as text, a number or true / false. The default, **Any**, treats `200` and `"200"` as equal.
- **Reorder** with the arrow buttons or Alt+Up / Alt+Down; a rule moves into a group from **More**, and out of one by moving it past the group's first or last rule. A deleted rule can be restored with **Undo**.

After you run **Test now**, every rule shows its verdict against that sample, with what the sample held: **Passes**, **Fails** (`Got 503.`), **Skipped** (an optional rule whose field is missing) or **Rule error** (the rule itself is broken, for example an invalid pattern). Verdicts update as you edit the rules. When you change what the check does, or where you test from, the verdicts are grayed and marked stale until you test again. In the test result, click a value to see the suggested rule and add it, or Shift+click to add it directly. A measurement (a duration, a size, a percentage or any number with a unit) is suggested as a bound with headroom, for example `Run time is less than 60 ms` for a 22 ms reading, because equality with one reading would fail the next run. Status codes, text, true / false and lists are suggested as they are.

Mistakes are shown without getting in your way: nothing turns red while you type, a format problem (an invalid JSONPath, pattern or number) shows once you leave the field, and after the first Save or Test every issue shows and updates live. A rule or group you add after that stays neutral (not counted in the section and Save issues) until you leave its fields or try to save or test again. The server checks the same rules on save.

### Rules on JSON response bodies

For a field that holds JSON (for example the HTTP response body), a rule can read a value inside it with a JSONPath. The path field suggests the paths seen in the last test. Leave the path empty to compare the whole value, for example to check that the body contains a word.

A JSONPath rule reads as a field of the body: the path `$.status` on the response body reads `Field status in the response body`.

- **A key equals a value**: `Field status in the response body is "ok"`.
- **No errors reported**: `Field errors in the response body is empty`.
- **A list has entries**: `Field items in the response body is not empty`, or `has more items than 0`.
- **Every item of a list**: a path that can match several values, such as `$.items[*].status`, asks which values must hold: **every value** (the default), **at least one value**, **no value** or **the item at index**. The rule sentence always says which, for example `Every value of field items[*].status in the response body is "up"`.

> [!NOTE]
> The test result is one sample response, a hint and not a schema. Values change between runs and fields can disappear; a rule that reads a missing field fails unless it is optional. A body that is not valid JSON fails a JSONPath rule (the run detail shows why), not the collection itself.

## How a check moves through the system

A simplified view of one run:

```text
[scheduler] ----> queue job ----> [executor] ----> [strategy.connect()]
                                       |                  |
                                       |                  v
                                       |          [collector(s) run]
                                       v                  |
                              record HealthCheckRun <-----+
                                       |
                                       v
                          [state evaluator] applies thresholds
                                       |
                                       v
                    non-healthy? -> report the check's problem
                                       |
                                       v
                          [aggregation] rolls into hourly bucket
```

The [problems](/checkstack/user-guide/concepts/problems/) platform decides which messages are due (opened, escalated, flapping, recovered) and sends each once, linking to the problem page. Maintenance windows and incident suppression mute problems there, so a problem that opened while muted stays silent for its whole life, including its recovery.

## UI tour

Health checks live under **Monitors > Health checks** (`/health-checks`). The page has two tabs:

| Tab | What you see and do there |
|-----|---------------------------|
| **Checks** | Every check with its current status, why it fails when it does, the system it runs on (or how many), its last run and its schedule. The **Type** and **System** filters are searchable. The status is the worst result across those systems, in the environment picked in the top bar. Click a check's name to open its editor; pause, resume and delete from the row. Anyone who may read health checks sees this list; the create and row actions appear only when you may manage. |
| **Runs** | Every run across checks, newest first, with the reason of every run that did not pass. Filter by result, health check, system, location and time. Click a run for its full result. Shown to users who manage health checks or systems (`/health-checks/runs`). |

The **Monitors** landing page shows how many checks are failing (down on at least one system).

**New health check** opens the editor at `/health-checks/new`. Its featured type chips are the templates: pick one, fill in the fields it needs, and optionally pick a system to create, assign and start the check in one save. With no checks yet, **New health check** on the empty page opens the same create page; there is no separate quick start dialog.

The platform notification defaults that every assignment inherits unless it sets its own live in **Settings > Platform > Health check settings** (`/settings/health-checks`), shown only to people whose role lets them manage all health checks. The old `/health-checks?tab=configure` address redirects there.

| Elsewhere | What you do there |
|-----------|-------------------|
| **System page, Checks tab** (`/systems/<id>/checks`) | Every check assigned to the system with its latest result. Open a check for its latency and status charts and run history (`/health-checks/<configId>/systems/<id>`, under **Monitors > Health checks** like every other run view), and a run for its full result. |
| **Health check editor** (`/health-checks/<configId>`) | Attach the check to a system and override its settings for that system under **Where it runs**. |

## Where to go next

- **Hands-on.** Walk through [Set up your first health check](/checkstack/user-guide/guides/first-health-check/).
- **Custom logic.** Read [Script health checks](/checkstack/user-guide/reference/script-health-checks/) for the scripted escape hatch.
- **Remote execution.** See [Satellites](/checkstack/user-guide/concepts/satellites/) when you need to monitor from elsewhere.
- **Notifications.** Read [Notifications](/checkstack/user-guide/concepts/notifications/) to understand who hears about a state change.
