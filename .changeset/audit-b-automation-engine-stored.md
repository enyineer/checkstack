---
"@checkstack/automation-backend": patch
"@checkstack/automation-common": minor
"@checkstack/automation-frontend": patch
---

Keep existing automations working after the upgrade.

- An automation that is longer than the limits for new ones still loads and runs. Before, one of them made the whole list fail.
- A deleted automation that came from a webhook subscription is no longer created again at every start.
- An unknown time zone in a condition is reported when you save, instead of the automation never running.
- Passwords and tokens of existing steps move to the secret storage ten minutes after the start, so an older instance that still runs can use them until it stops.
- An automation that came from a webhook subscription delivers every event again: it now uses `parallel` with up to 1000 runs at the same time instead of `single`. One that you gave a waiting step or a mode per context keeps its mode.
