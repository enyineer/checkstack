---
title: "Set up your first health check"
description: "Walk through creating your first system, attaching an HTTP health check, and watching the first run come back from the executor."
---

This walkthrough takes you from a fresh Checkstack install to a running HTTP health check returning live data. The HTTP strategy is the easiest to demo because it only needs a URL, but every other strategy follows the same flow.

## 1. Sign in

Sign in to Checkstack as a user with the `catalog.systems.manage` and `healthcheck.configuration.manage` access rules. Both rules are included in the built-in administrator role.

You land on [Home](/checkstack/user-guide/concepts/home/), which lists what needs attention right now. On a fresh install it is empty. The sidebar on the left has six areas (**Home**, **Systems**, **Monitors**, **Incidents**, **Explore**, **Automations**) and **Settings** at the bottom; this guide uses **Systems** and **Monitors**. See [Navigating the app](/checkstack/user-guide/concepts/navigating-the-app/) for a tour.

## 2. Create a system

A system is the unit of organisation in Checkstack: it groups one or more health checks, tracks an overall health status, and is the thing notifications and incidents reference. Read [Systems and groups](/checkstack/user-guide/concepts/systems-and-groups/) for the full mental model.

1. Open **Systems** in the sidebar (`/systems`).
2. Click **Add system** in the page header (or **Add your first system** on an empty install). The **Create system** dialog opens.
3. Fill in the form:
   - **Name** - for example `Payments API`.
   - **Description** - optional, one or two sentences describing what the system does.
4. Click **Create system**.

The new system appears in the Systems table with the status **No data**. It stays there until the first health check returns a result.

> [!TIP]
> Need prod **and** staging? Do not clone the system. Attach
> [Environments](/checkstack/user-guide/concepts/environments/) to the one
> system instead, and a single assignment runs the check once per environment.
> One system, many environments - never one system per environment.

## 3. Start the health check wizard

1. Open **Monitors > Health checks** in the sidebar (`/health-checks`).
2. Click **Create check** in the page header. The address changes to `/health-checks/new`.

You land on the **Create health check** page, a grid of every strategy installed on this instance grouped by category (Network, HTTP, Database, Script, and so on). Hover any card to see its description; use the **Search strategies** box if the list is long.

> [!TIP]
> For a plain URL check you can skip the manual steps below: click **Quick start** next to **Create check** and the dialog creates (or picks) the system, the HTTP check and its assignment in one pass.

> [!TIP]
> The strategies in the picker come from installed plugins. If you do not see a strategy you need, install the corresponding plugin from **Settings > Platform > Plugins** (see [Install a plugin](/checkstack/user-guide/guides/install-a-plugin/)) and refresh.

## 4. Pick the HTTP strategy

Click the **HTTP/HTTPS Health Check** card. The platform navigates to the health check editor with the HTTP strategy preselected.

## 5. Configure the check

The editor is a split-pane IDE. The left tree lists the editable sections: **General**, your **Check items**, and (while you create the check) **Assignment > Systems**. Walk through each one:

### General

- **Name** - a friendly label, for example `Payments API root`.
- **Interval (seconds)** - how often the check runs. `60` is a sensible starting value; the platform enforces a minimum.

Below those fields, the **Strategy configuration** block holds settings that apply to every request of this strategy. The HTTP strategy itself only needs global request defaults; the actual URL lives on a check item. Leave the defaults unless you have specific timeout requirements.

If the endpoint requires authentication, pick a scheme in the **Auth type** dropdown:

- **none** (default) - no `Authorization` header is sent.
- **basic** - enter a username and password; requests carry `Authorization: Basic <base64(username:password)>`.
- **token** - enter a token; requests carry `Authorization: Bearer <token>`.

Passwords and tokens are secret fields: they are stored encrypted and redacted in the UI. A check item that sets its own `Authorization` header takes precedence over the strategy-level setting.

### Check items

A check item is one probe the check runs. The HTTP strategy ships with a built-in **HTTP request** item (a "collector" in the developer docs). Select **Add check item...** in the tree if it is not there yet, then configure:

- **URL** - the endpoint to call, for example `https://api.example.com/healthz`.
- **Method** - `GET` for most health checks.
- **Timeout** - the HTTP timeout in milliseconds. Defaults work for most cases.

Then add an assertion in the item's **Assertions** section that says what healthy looks like, for example **Status code** equals `200`. A request that completes always counts as a successful probe; the assertions decide whether the system is healthy.

> [!NOTE]
> The check item exposes additional fields (headers, body) that are useful for protected endpoints. See the in-editor help text for each field.

## 6. Attach the check to your system

The editor tree shows an **Assignment** section with a **Systems** node listing the systems this check will apply to.

> [!NOTE]
> **What is an assignment, and why does a check need one?**
>
> An assignment is the link row between this check configuration and a system.
> The check does **not** run until it is assigned - creating the assignment is
> what schedules it. The assignment also carries this system's overrides: its
> state thresholds, its retention, and the **per-environment fan-out** (one run
> per environment the system belongs to). See
> [Assignments](/checkstack/user-guide/concepts/health-checks/#assignments) for
> the full model.

```mermaid
flowchart LR
    C["Check configuration<br/>(strategy + check items)"]
    C -->|"assign to a system"| A{{"Assignment"}}
    A -->|"schedules runs"| S["System · Payments API"]
    S -->|"one run per environment"| R1["Run · production"]
    S --> R2["Run · staging"]
    S --> R3["Run · no environment"]
```

1. Select the **Systems** node under **Assignment** in the tree.
2. Tick the `Payments API` system you created in step 2.

Per-system settings (state thresholds, environment fan-out, notifications, retention) are tuned after saving, in the saved check's **Assignment** section (one node per assigned system). The threshold defaults are 1 failure to mark degraded, 3 failures to mark unhealthy.

## 7. Save

Click **Save** in the top-right corner. The editor validates the config, persists it, creates the assignment, and schedules the first run. You land in the saved check's editor, where the **Assignment** section now lists `Payments API` with its per-system panels.

## 8. Watch the first result

The first execution kicks off within a few seconds:

1. Open **Systems** and click the `Payments API` system. Its page opens at `/systems/<id>`.
2. Open the **Checks** tab (`/systems/<id>/checks`). It lists the new health check, which shows a result once the first run completes. The tab's count turns red ("1/1") while the check fails.
3. Click the check name to see the run history, a latency chart, and per-check-item charts (`/systems/<id>/health-checks/<configId>`).

If the result is unhealthy, the detail panel surfaces the error message returned by the check item (HTTP status, timeout, connection refused, and so on).

## 9. Iterate

From here you can:

- Add more check items to the same check to assert response body content, certificate expiry, or custom headers.
- Add more checks to the system - for example a Postgres connectivity check from the same plugin family.
- Run the check from a remote location by attaching a satellite. See [Connect a satellite](/checkstack/user-guide/guides/connect-a-satellite/).
- Suppress notifications for known disruptions. See [Silence alerts](/checkstack/user-guide/guides/silence-alerts/).

> [!IMPORTANT]
> Failing health checks do NOT auto-open incidents. They flip the system status, burn SLO error budget, and notify the system's followers, but the incident timeline is reported by hand. See [Open and resolve an incident](/checkstack/user-guide/guides/open-and-resolve-incident/).

## See also

- [Health checks](/checkstack/user-guide/concepts/health-checks/) - the underlying model.
- [Script health checks](/checkstack/user-guide/reference/script-health-checks/) - reach for these when no built-in strategy fits.
- [Health check strategies (developer)](/checkstack/developer-guide/backend/healthchecks/strategies/) - build your own strategy as a plugin.
