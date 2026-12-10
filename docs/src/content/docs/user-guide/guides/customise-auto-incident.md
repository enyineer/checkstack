---
title: "Build auto-incident automations"
description: "Auto-incident is automation-driven - build your own automations that open and close incidents from health state and flapping."
---

Checkstack does not open or close incidents for you out of the box. Opening an incident when a system stays unhealthy, closing it after recovery, and reacting to flapping all ship as ordinary automations that you author, edit, disable, or extend. This guide shows the building blocks and two recipes you can copy.

## What changed

Earlier versions hardcoded auto-incident behaviour driven by each health-check assignment's notification policy (sustained-unhealthy duration, auto-close cooldown, maintenance suppression). That path, and the automatic seeding that briefly replaced it, are gone. Auto-incidents are now entirely yours to build: nothing is created automatically, so you opt in exactly where you want it.

The health-check plugin provides the signals you build on:

- **System becomes unhealthy** (`healthcheck.system_becomes_unhealthy`) - an outcome trigger: it fires when a system in its target stops being healthy. Turn on `includeDegraded` to count a degraded system too. Pick the systems with a target (a group, a team, single systems or environments).
- **System recovers** (`healthcheck.system_recovers`) - the system is healthy again.
- `healthcheck.system_health_changed` - every aggregated-health transition (carries `previousStatus` / `newStatus`), for when you need the raw change.

Combine an outcome trigger with `for:` (it must hold for a while) or `window:` (it happened N times in M minutes, per system) - see the recipes below.

> [!TIP]
> To keep one open incident per system, set `dedupe_open_for_system: true` on the `incident.create` action. When on, `incident.create` reuses an existing open incident on the system instead of opening a duplicate, so several failing checks fold into a single incident.

> [!TIP]
> Both recipes below ship as templates. Open **Automations**, then the **Templates** tab, and pick **Open an incident when a system stays down** or **Open an incident when a system flaps** to start from a working automation instead of a blank editor. Pick the systems to watch before you save.

## Recipes

### Sustained unhealthy

Open an incident after a system has been down for a while, then resolve it once it recovers.

```yaml
triggers:
  - event: healthcheck.system_becomes_unhealthy
    target: { groups: [grp_payments] }  # the systems to watch
    config: { includeDegraded: true }   # degraded counts as down too
    for: { minutes: 30 }                # wait 30 min of continuous outage
conditions:
  - "!health.system.in_maintenance"     # skip while THIS system is in maintenance
mode: single
concurrency_scope: context_key          # one in-flight run per system
actions:
  - id: open_incident
    action: incident.create
    config:
      severity: critical
      systemIds: ["{{ trigger.payload.systemId }}"]
      suppressNotifications: true       # silence channel spam while open
      dedupe_open_for_system: true      # reuse the system's open incident
  - id: await_recovery
    wait_until:
      condition:
        and:
          - "health.system.status == 'healthy'"
          - "health.system.in_status_since | older_than(30 | minutes)"
  - id: resolve_incident
    action: incident.resolve            # consumes the incident opened above
```

The trigger's `for:` dwell re-confirms the system is still down after the duration before opening (a recovery within the window cancels it). Each system of the target counts on its own, and the run is about the system that went down. After opening, the run waits until the system has been healthy continuously for the cooldown, then resolves the same incident. `concurrency_scope: context_key` with `mode: single` keeps one in-flight run per system, so a flapping system never stacks duplicate incidents.

> [!NOTE]
> The maintenance check is `!health.system.in_maintenance`, which reads the system the run is about. An outcome condition such as "System is in maintenance" reads a fixed target instead: over the whole group it would also skip an outage on a system whose neighbour is in maintenance.

### Flapping

React to flapping: open an incident when a system stops being healthy too often. Flapping is the trigger `window:` rate gate over the "System becomes unhealthy" outcome - no dedicated flapping event.

```yaml
triggers:
  - event: healthcheck.system_becomes_unhealthy
    id: flapping
    target: { groups: [grp_payments] }
    config: { includeDegraded: true }  # every healthy -> not healthy edge counts
    window:
      count: 3        # outages that count as flapping
      minutes: 60     # sliding window the outages are counted over
      refire: once    # fire on the crossing edge, not every subsequent outage
conditions:
  - "!health.system.in_maintenance"
actions:
  - id: open_incident
    action: incident.create
    config:
      severity: critical
      systemIds: ["{{ trigger.payload.systemId }}"]
      dedupe_open_for_system: true      # reuse the system's open incident
```

The engine records each outage in a durable window log and counts the rows within the trailing window, per system. Only the edge from healthy to not healthy counts, so a system that moves between degraded and unhealthy while already down does not add to the count. `refire: once` opens an incident on the crossing edge (the 3rd outage) and re-arms as old outages age out, so a flapping system pages once rather than on every subsequent flip. The threshold lives next to the automation that reacts to it - there is no per-check policy to keep in sync. Flapping is per-SYSTEM (the aggregated health), not per-check.

## Customising

Open **Automations** and build or edit these like any other automation:

- Change the dwell or cooldown with the duration widgets on the trigger and the `wait_until` card.
- Add quiet-hours routing with a `time` condition, or escalate via a `notification.send` action.
- Drop auto-close by omitting the `wait_until` + `resolve` actions (the incident then stays open until resolved manually).
- Require a different severity, add a Jira ticket, post to Slack - compose any registered actions.
- Turn `dedupe_open_for_system` off on an `incident.create` if you want a separate incident per occurrence instead of one shared per system.

> [!NOTE]
> One open incident per system is preserved by the `dedupe_open_for_system` flag on the `incident.create` action. The first transition to cross a threshold opens the incident; other sustained or flapping signals on the same system reuse it. Remove the flag if you prefer a separate incident per occurrence.
