---
title: "Monitor a service across staging and production"
description: "Create two environments, attach a system to both, and configure one HTTP health check that fans out per environment using config templating."
---

This guide walks through the full environments workflow: creating environments in the catalog, attaching a system to them, and writing one HTTP health check that runs against each environment's base URL using `{{ environment.baseUrl }}` templating. You end with per-environment health values, per-environment run history, and the system rollup -- all from a single check configuration.

Read [Environments](/checkstack/user-guide/concepts/environments/) first for the mental model.

## What you need

- A Checkstack instance with the HTTP plugin installed.
- The `catalog.environment.manage` and `healthcheck.healthcheck.manage` access rules (both are in the built-in administrator role).

---

## 1. Create the environments

Open **Systems > Environments** in the sidebar (`/systems/environments`).

### Create a staging environment

1. Click **New environment**. The **New environment** page opens.
2. Under **Basics**, set **Name** to `staging`.
3. Under **Custom fields**, add:
   - Key: `baseUrl`, Value: `https://staging.example.com`
4. Click **Create environment** in the save bar. You return to the Environments list.

### Create a production environment

1. Click **New environment** again.
2. Set **Name** to `production`.
3. Under **Custom fields**, add:
   - Key: `baseUrl`, Value: `https://api.example.com`
4. Click **Create environment**.

---

## 2. Attach the system to both environments

1. Open **Systems** and click **Edit list** in the page header (`/systems?configure=1`).
2. Find the system you want to monitor (for example `Payments API`) and use its **environment chips** (the attach menu on the row) to add both `staging` and `production`. You can also work the other way round from **Systems > Environments** and attach systems to an environment there.

Membership saves immediately as you toggle it. The system now belongs to both environments; on the next health check run the executor reads this membership from the catalog and fans out accordingly.

> [!NOTE]
> Environment membership is many-to-many and lives only in the catalog's Postgres tables. Every pod re-reads it on every tick via the catalog RPC, so there is no pod-local membership state.

---

## 3. Create the HTTP health check with a templated URL

1. Open **Monitors > Health checks** (`/health-checks`) and click **New health check**.
2. Under **What to check**, click the **Website or API** chip.
3. Set **Name** to `Payments API /healthz`, and under **Where it runs** set **How often** to every minute.

### Add the HTTP request check item

1. If there is no check item yet, select **Add check item** and choose **HTTP request**.
2. In the item's **URL** field, enter:

   ```text
   {{ environment.baseUrl }}/healthz
   ```

3. Set **Method** to `GET`.
4. In the **Rules** section, keep or add **Status code** equals `200`.
5. Leave the other fields at their defaults.

The URL field is marked `x-templatable`. At run time, before the HTTP request is made, the executor renders `{{ environment.baseUrl }}` against the resolved environment's custom fields. The result for staging is `https://staging.example.com/healthz`; for production it is `https://api.example.com/healthz`.

Templating is not limited to HTTP. Most connection and target fields across the built-in check types support `{{ … }}`, so the same "one config, many environments" pattern works for a database host, an SSH command, a DNS hostname, a gRPC host, and more. The available variables are the selected environment's custom fields (`{{ environment.<key> }}`), the check metadata (`{{ check.id }}`, `{{ check.name }}`, `{{ check.intervalSeconds }}`), and the system metadata (`{{ system.id }}`, `{{ system.name }}`).

> [!TIP]
> A field that accepts templating shows a small **Templating** badge next to its label, and typing `{{` offers autocomplete for the available variables. Pick a system and an environment under **Test as** in the editor's test panel and a **Preview** line appears under each templatable field, resolving the template against that environment's custom fields so you can confirm the substitution looks right before saving. **Test now** then runs the check against that environment.

> [!WARNING]
> If the check signs in with a password or token, fill in **Allowed hosts** in its settings, or it cannot be saved. Otherwise everyone who can edit the environment's or the system's fields could send the credentials to another server. See [Keep credentials on your own hosts](/checkstack/user-guide/concepts/environments/#keep-credentials-on-your-own-hosts).

### Assign to the system

1. Under **Where it runs**, click **Add system** and pick the `Payments API` system.
2. Click **Create health check**.

---

## 4. Configure the environment fan-out

Open the `Payments API /healthz` check from the **Health checks** list. Under **Where it runs**, **For all systems** sets the environments for every system; to change them for `Payments API` alone, select its row and choose **Override** next to **Environments**.

**Environments** offers three modes:

| Mode | Meaning |
|---|---|
| **All environments** | Run once per environment the system belongs to. Adding or removing the system from an environment updates the fan-out on the next tick. |
| **Specific** | Run only for the environments you select explicitly. |
| **None** | Opt out of fan-out; run exactly once with no environment context. |

Leave **All environments** selected (the default). With staging and production attached, the check now fans out to two runs per tick.

> [!NOTE]
> If the system belongs to no environment, the **Environments** section shows a "No environment configured" empty-state instead of the mode selector. Attach the system to at least one environment in the catalog (step 2) to enable per-environment fan-out. The check still runs once with no environment context until then.

> [!NOTE]
> If you later add a third environment (for example `canary`) to the system and the assignment is still in **All environments** mode, the next tick automatically picks it up with no config change.

> [!NOTE]
> When you **disable an environment on the assignment** (switch to **Specific** and deselect it, or choose **None**), that environment stops fanning out and its last health value is dropped from the system rollup and badge **immediately** - it no longer keeps the system unhealthy. Its historical per-environment slice is preserved but moves under **Old checks** in the system overview so you can still inspect it.
>
> The same applies when you **remove the system from an environment** in the catalog: under **All environments**, that environment stops counting within seconds, and an outage it held open ends, for the system and for that environment. An automation that waits on it (`for:`) does not fire. The same happens when you delete the environment. If the catalog cannot be read, the last known environments keep counting until it can.

---

## 5. Watch the per-environment results

After the first run, open the system's health check drawer:

- The runs table shows one row per environment per tick. The **Environment** column identifies which environment each row belongs to.
- Run history groups by environment so you can compare staging and production latency and failure rates independently.
- The system overview shows one row per **slice** - one environment as probed from one location. A row that is degraded or unhealthy shows when it was **last healthy** (for example "Healthy until 2h ago"), so you can see at a glance since when that slice has been failing without opening the drawer.

### Checks probed from more than one location

A check can run from the core and from one or more satellites (see [Satellites](/checkstack/user-guide/concepts/satellites/)). Each location is evaluated **on its own**, and the worst result decides the check's status - the same way environments work.

This matters because the two are genuinely different situations: a service that is reachable from your core but not from a satellite in another region is not healthy, it is unreachable for the people that satellite speaks for.

- The system overview names the location on each row (for example **EU West**) as soon as a check runs from more than one location, so you can tell which location is failing. A check that only ever runs on the core shows no location - there is nothing to disambiguate.
- Removing a satellite from a check retires its slice: the history stays, but it moves under **Old checks** and stops counting toward the check's status.

### How the fan-out is counted on Home

Home's triage list and the **System health** dashboard widget report **one issue per failing check and environment**, not one per probe. A check that fans out to three environments where one environment is failing shows one row, for that environment, and the row's environment filter works as you expect. If two environments fail, you see two rows for the check.

Locations collapse inside an environment. One environment probed from the core and from one satellite is two probes (slices) but at most one row: when only the satellite fails, the row reads **"Down from EU West (1 of 2 locations)"**. A check with no environments that runs only on the core is one row with no location detail.

### One notification per environment outage

When a fanned-out environment changes health, you get a single notification scoped to that environment (for example "... is down in environment **production**"). The system rollup ("... is unhealthy") describes the same outage, so it is **not** sent as a second, duplicate notification - the per-environment notification already tells you which environment is affected. The rollup notification is still sent for a system with no environments, and the rollup status change is still recorded and still drives automations (see section 6).

---

## 6. Read per-environment health in automations

The health triggers (`healthcheck.system_degraded`, `healthcheck.system_healthy`, `healthcheck.system_health_changed`) fire for **both** per-environment changes and the system rollup:

- A per-environment change carries `trigger.payload.environmentId` (the environment id) and `trigger.payload.systemId`.
- The system rollup change carries only `trigger.payload.systemId` (no `environmentId`).

### Open an incident only when production is down

```yaml
triggers:
  - event: healthcheck.system_degraded
    filter: "trigger.payload.environmentId == '<environment id>'"
actions:
  - id: open_incident
    action: incident.create
    config:
      title: "{{ trigger.payload.systemName }} is degraded in production"
      severity: major
      systemIds: ["{{ trigger.payload.systemId }}"]
```

### Alert on any environment change (default behavior)

An automation that does not reference `environmentId` continues to fire off the system rollup, exactly as it did before environments. The rollup is the worst status across all environments, so existing automations keep working without modification.

---

## 7. Use environment values in scripts

If you are using a script check item instead of (or alongside) the HTTP request item, the resolved environment is available in two ways:

**Shell script:**

```sh
echo "checking ${CHECKSTACK_ENV_NAME} at ${CHECKSTACK_ENV_BASE_URL}"
curl -sf "${CHECKSTACK_ENV_BASE_URL}/healthz" || exit 1
```

The custom field `baseUrl` is injected as `CHECKSTACK_ENV_BASE_URL` (camelCase split to `UPPER_SNAKE_CASE`). See [Script health checks](/checkstack/user-guide/reference/script-health-checks/) for the full variable reference.

**Inline TypeScript:**

```ts
import { defineHealthCheck } from "@checkstack/sdk/healthcheck";

const baseUrl = context.environment?.fields.baseUrl ?? "http://localhost";
const resp = await fetch(`${baseUrl}/healthz`);
export default defineHealthCheck({
  success: resp.ok,
  message: `${context.environment?.name ?? "env-less"}: HTTP ${resp.status}`,
});
```

`context.environment` is `undefined` when the run has no environment (the **None** assignment mode, or **All environments** with no membership).

---

## What you built

| Component | What it does |
|---|---|
| `staging` environment | Carries `baseUrl: https://staging.example.com` |
| `production` environment | Carries `baseUrl: https://api.example.com` |
| `Payments API` system | Belongs to both environments |
| `Payments API /healthz` check | One config, runs against each environment's `baseUrl` per tick |
| Per-environment health | `payments-api::staging` and `payments-api::production` tracked independently |
| System rollup | Worst-status rollup, same id as before, picked up by existing automations |

To extend this pattern to more environments, add a new environment in the catalog, attach the system to it, and the next tick fans out automatically - no check config change needed.
