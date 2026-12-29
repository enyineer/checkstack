---
title: "Monitor cron jobs and scheduled tasks"
description: "Use a Push check to alert when a backup, report or other scheduled job does not call Checkstack on time, or reports a failure."
---

A **Push** check turns the usual monitoring direction around. Instead of Checkstack probing a target on a timer, your job calls Checkstack when it runs. If an expected call does not arrive in time, the check turns unhealthy. That is how you notice a backup that silently stopped, a cron job on a host that went away, or a CI pipeline nobody runs anymore.

Use it for anything that has no port to probe: nightly backups, certificate renewals, report generators, data syncs, CronJobs in Kubernetes, scheduled GitHub Actions.

## How it works

1. You create a Push check and tell it when to expect calls: every N minutes, or on a cron schedule in a time zone, plus a grace period.
2. You assign the check to a system and create its **ping URL** in the check's per-system settings. The URL is shown once.
3. Your job calls the URL when it finishes (and optionally when it starts).
4. Every call becomes a health check run, shown with the source **Push** in the run history. A call that reports a failure turns the check unhealthy through the check's rules, like any other check item. A call that never arrives becomes an unhealthy run stamped at the time it was due.

Checkstack never connects to your job. A push check has no timer, so its stored interval is the expected gap between calls, taken from the schedule. Push checks run on the core instance only; they cannot be assigned to satellites.

## Create the check

1. Open **Health checks** and create a check. Pick the type **Push (cron and job monitor)**.
2. Choose the schedule:
   - **Every N minutes** when the job runs at a regular interval. The check expects a call within N minutes of the previous one.
   - **Cron expression** when the job runs on a calendar schedule. Enter the five-field expression and the time zone it is read in, for example `0 2 * * *` in `Europe/Berlin`. Daylight saving time is followed.
3. Set the **grace period**: how long after the expected time a call may still arrive before the check turns unhealthy. Backups that sometimes run long need a longer grace period.
4. Turn on **Expect a start ping** if the job calls `/start` when it begins. Checkstack then measures the run time and turns the check unhealthy when a started run does not finish within **Longest run**. A new start does not reset that limit for a run that never finished, so a job that crashes every time is noticed even when it starts often.
5. Assign the check to a system, save it, and open that system's settings in the editor. Choose **Create URL**.

The check is unhealthy after the first failed or missed run. If one bad run is nothing to worry about, raise the thresholds under **Alerting**.

When you change the schedule, the next expected call follows the new schedule at once, counted from the last call.

A new URL starts in **Waiting for the first ping**: nothing is overdue and no missed run is recorded until the first call arrives, so you can create the URL before the job is scheduled. After the first call every window is watched. To be alerted when the very first call does not arrive, turn on **Alert if no call arrives in the first window**: the clock then starts when the URL is created.

> [!IMPORTANT]
> The URL contains a secret token and is shown once. Only a hash of the token is stored, so it cannot be shown again. If you lose it, use **Replace URL** to get a new one; the old URL stops working at once.

With environments, each environment of the system gets its own URL, so a failure in staging never reads as a failure in production.

The URL is not part of the check's configuration, so it never appears in GitOps files or API reads. When GitOps creates a Push check and its assignment, open the system's settings in the editor and create the URL there.

## Call the URL

The URL is `https://your-checkstack/api/push/<token>`. It accepts `GET` and `POST`.

| Call | Meaning |
| --- | --- |
| `/api/push/<token>` | The job finished successfully. |
| `/api/push/<token>/fail` | The job reported a failure. |
| `/api/push/<token>/<exit code>` | The job finished with this exit code. `0` is success, anything else is a failure. |
| `/api/push/<token>/start` | The job started (only with **Expect a start ping**). |

You can also send the token as `Authorization: Bearer <token>` to `/api/push` (and `/api/push/fail`, `/api/push/start`) so it never appears in a URL.

### A crontab line

Report the exit code of the job in the same line. `-fsS` shows errors but not progress, `-m 10` stops a hung connection, and `--retry 3` survives a short network blip:

```bash
0 2 * * * /usr/local/bin/backup.sh; curl -fsS -m 10 --retry 3 -o /dev/null https://checkstack.example.com/api/push/<token>/$?
```

With a start ping, so Checkstack measures how long the job runs:

```bash
0 2 * * * curl -fsS -m 10 --retry 3 -o /dev/null https://checkstack.example.com/api/push/<token>/start; /usr/local/bin/backup.sh; curl -fsS -m 10 --retry 3 -o /dev/null https://checkstack.example.com/api/push/<token>/$?
```

### Details of the run

Add a message, a duration or a small JSON document to a call. Each becomes a value you can write a rule on:

```bash
curl -fsS -m 10 --retry 3 -o /dev/null \
  -H 'Content-Type: application/json' \
  -d '{"message":"backup finished","durationMs":84210,"payload":{"rows":12873}}' \
  https://checkstack.example.com/api/push/<token>
```

| Field | Where | Notes |
| --- | --- | --- |
| `status` | query or body | `ok` or `fail`. |
| `message` (or `msg`) | query or body | Up to 2,000 characters. A plain text body is also taken as the message. |
| `exitCode` (or `exit`) | query or body | An integer. Non-zero is a failure. |
| `durationMs` (or `duration`) | query or body | Milliseconds. Without it, the time between the start and finish calls is used. |
| `payload` (or `data`) | JSON or form body, query | Valid JSON up to 16,000 characters, for rules with a JSON path. |

Send an `Idempotency-Key` header to make your own retries safe: calls with the same key record one run. Without it, a retry of a call whose first attempt failed on the server also records one run. Checkstack answers with a server error when it could not store a failure or open its problem, so `--retry` tries again.

The request body is limited to 64 KB.

### GitHub Actions

Report the result of a scheduled workflow, whether it passed or failed:

```yaml
name: nightly-sync
on:
  schedule:
    - cron: "0 3 * * *"
jobs:
  sync:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: ./scripts/sync.sh
      - name: Report to Checkstack
        if: always()
        run: |
          if [ "${{ job.status }}" = "success" ]; then path=""; else path="/fail"; fi
          curl -fsS -m 10 --retry 3 -o /dev/null \
            -H "Authorization: Bearer ${{ secrets.CHECKSTACK_PUSH_TOKEN }}" \
            "https://checkstack.example.com/api/push${path}"
```

Store the token as a repository secret, as above. If the workflow stops being scheduled (a repository inactive for 60 days disables scheduled workflows), the missed call turns the check unhealthy.

### Kubernetes CronJob

Call the URL from the job container. The curl image is small, and `restartPolicy: Never` keeps one run per attempt:

```yaml
apiVersion: batch/v1
kind: CronJob
metadata:
  name: nightly-report
spec:
  schedule: "0 2 * * *"
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: Never
          containers:
            - name: report
              image: registry.example.com/report:1.4.0
              command: ["/bin/sh", "-c"]
              args:
                - |
                  curl -fsS -m 10 --retry 3 -o /dev/null "$CHECKSTACK_PUSH_URL/start"
                  /app/report
                  curl -fsS -m 10 --retry 3 -o /dev/null "$CHECKSTACK_PUSH_URL/$?"
              env:
                - name: CHECKSTACK_PUSH_URL
                  valueFrom:
                    secretKeyRef:
                      name: checkstack-push
                      key: url
```

Keep the URL in a Secret (`kubectl create secret generic checkstack-push --from-literal=url=https://checkstack.example.com/api/push/<token>`).

### systemd and PowerShell

The ping URL panel in the editor also generates a systemd service unit (reporting success or failure from `ExecStopPost`) and a PowerShell script for Windows Task Scheduler. Open the snippet tabs after you create the URL.

## Rules on a call

The **Job ping** check item exposes what the job reported, so you can write rules on it like on any other check item:

| Value | Meaning |
| --- | --- |
| Reported status | `ok` or `fail`. When a check item has no rules, Checkstack applies the default rule (status equals `ok`), also for checks created through the API or GitOps. Rules you add replace it. |
| Exit code | The exit code, when the job sent one. |
| Job duration | Milliseconds, reported or measured between the start and finish calls. |
| Message | The text the job sent. |
| Data (JSON) | The JSON the job sent; write rules with a JSON path such as `$.rows`. |
| Time since previous call | Seconds since the last finish call. |

A failure reported by the job is a **value**, not a transport error: the job did call, so the run completes and your rules decide the health state. Only a call that never arrives (a missed window) is a transport-style failure.

Example: alert when a backup is too small or too slow. Add the rules **Data (JSON)** `$.rows` greater than `1000` and **Job duration** less than `1800000` (30 minutes).

## What does not count as a miss

- A **paused** check records no missed runs, and its URL answers as if it did not exist until you resume it. The same goes for a check that is paused on one system only. The URL stays the same.
- A system in a **maintenance window** records no missed runs. The next expected call after the window is watched normally.
- A missed window is recorded once, even if the pod that found it crashed halfway: the window is reclaimed after two minutes and recorded under one key.
- After a long outage Checkstack records **one** missed run, then waits for the next real window. It never backfills a run for every call that was missed.

## Limits and safety

- Calls are rate limited per client IP and per URL. Repeated identical calls within 10 seconds are counted once; a failure is never hidden by a success that came just before it.
- A wrong, replaced, paused or removed URL answers an identical `404`, so a response never reveals whether a URL exists.
- Push URLs are never served on a status page's custom domain.
- The token is removed from the request logs. Treat the URL like a password and replace it if it leaks.
