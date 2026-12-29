---
"@checkstack/healthcheck-backend": patch
---

Health check schedules follow every change and repair themselves.

- The schedule is brought in line with the settings every minute, not only when Checkstack starts. A schedule that was lost (for example because the queue lost its data) comes back within a minute.
- Changing a system's environments, deleting an environment, changing a check's interval, turning a check off, removing it from a system, deleting it, and the automation actions that turn a check on or off take effect right away. Before, some of these left old runs in place or did not start new ones until a restart.
- A check whose selected environments no longer exist does not run anymore. Before, it ran once without an environment, which could report a false outage.
- When a system's environments cannot be read, nothing is scheduled, stopped or closed, and satellites keep the checks they have.
- A last run with a time in the future no longer delays the next run.
