---
"@checkstack/ui": patch
"@checkstack/dependency-frontend": patch
---

Editor fixes found while verifying the SLO, dependency, incident and maintenance editors.

- `DurationInput` no longer offers units finer than its `min`: the maintenance window duration (at least one minute) is typed in minutes, hours or days, not milliseconds or seconds.
- The add-dependency form drops a "Circular dependency detected" panel once another upstream system is picked, instead of blaming the new choice for the old rejection.
