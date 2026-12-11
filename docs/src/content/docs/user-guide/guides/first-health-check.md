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

## 3. Open the health check editor

1. Open **Monitors > Health checks** in the sidebar (`/health-checks`).
2. Click **Create check** in the page header. The address changes to `/health-checks/new`.

You land on the health check editor: one page with the sections **What to check**, **Rules**, **Where it runs**, **Alerting** and **More**, a test panel and one **Save**. Nothing is written until you save.

> [!TIP]
> For a common check you can take a shortcut: click **Quick start** next to **Create check**, pick a type (for example **Website or API**), fill in the few fields it needs (such as the URL) and optionally pick a system. **Continue in editor** opens the editor with that draft filled in. **Create and start** creates the check, assigns it and starts it in one step; it stays disabled, with a hint, until you pick a system.

## 4. Pick what to check

Under **What to check**, click the **Website or API** chip. It sets up an HTTP check with an **HTTP request** check item and its recommended rules. **More types** lists every type installed on this instance, grouped and searchable.

> [!TIP]
> The types come from installed plugins. If you do not see the one you need, install the corresponding plugin from **Settings > Platform > Plugins** (see [Install a plugin](/checkstack/user-guide/guides/install-a-plugin/)) and refresh.

## 5. Configure the check

### The type's settings

The HTTP type's settings apply to every request of the check. Leave the defaults unless you have specific timeout requirements. **Setup guide** explains them.

If the endpoint requires authentication, pick a scheme in the **Authentication** dropdown:

- **None** (default) - no `Authorization` header is sent.
- **Basic** - enter a **Username** and **Password**; requests carry `Authorization: Basic <base64(username:password)>`.
- **Bearer token** - enter the **Bearer token**; requests carry `Authorization: Bearer <token>`.

Passwords and tokens are secret fields: they are stored encrypted and redacted in the UI. A check item that sets its own `Authorization` header takes precedence over the type-level setting.

### Check items

A check item is one probe the check runs (a "collector" in the developer docs). The **HTTP request** item is already there. Fill in:

- **URL** - the endpoint to call, for example `https://api.example.com/healthz`.
- **Method** - `GET` for most health checks.
- **Request timeout** - how long to wait for the response, in milliseconds. The type's **Check timeout** caps the whole check. Defaults work for most cases.

The **Name** follows the URL until you type your own, for example `Payments API root`. **Also check** adds another check item.

### Rules

The **Rules** section says what healthy looks like, per check item, for example **Status code** equals `200`. A request that completes always counts as a successful probe; the rules decide whether the system is healthy.

To see the real response first, click **Test now** in the test panel. Click a value in the result (for example the status code) to add a rule for it.

> [!NOTE]
> The check item exposes additional fields (headers, body) that are useful for protected endpoints. See the in-editor help text for each field.

## 6. Attach the check to your system

The **Where it runs** section lists the systems this check runs on.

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

1. Click **Add system** and pick the `Payments API` system you created in step 2.
2. Leave **How often** at its default, or set it (every minute is a sensible start). The line below it shows how many runs a day that adds up to.

The settings under **For all systems** and in **Alerting** apply to every system. To change one for `Payments API` alone, select its row and choose **Override** for that setting. The defaults mark the system degraded after 1 failed run and unhealthy after 3.

## 7. Save

Click **Save and start** in the footer. Save writes the check and its system in one go and schedules the first run. If something in the draft needs fixing, the footer lists it with a link to the field instead. You stay in the editor, now on the saved check's address.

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
