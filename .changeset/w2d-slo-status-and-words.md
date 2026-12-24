---
"@checkstack/slo-common": major
"@checkstack/slo-backend": minor
"@checkstack/slo-frontend": minor
"@checkstack/catalog-frontend": patch
---

A missed SLO no longer makes a system look down, and every SLO text says in plain words what happened.

- A missed SLO is Degraded on the system page, in the systems list, on the map, on Home and on status pages, never Down: it looks back over days, so the system can be fine right now. The reason reads "SLO missed: up 99.5% of the last 30 days, target 99.9%".
- An SLO on one health check names that check everywhere. It said "all checks" before.
- "Error budget" is now "Downtime left" and "Burn rate" is "Pace" ("2.7 times too fast"). Every bar shows what is left, the same number as the text next to it, also on phone cards.
- The SLO page shows what used up the allowed downtime with the minutes of each dependency, also when the system alone used more than allowed, with a mark where the allowed downtime ends. Its title line links to the system and the health check.
- The thresholds of an SLO now set the colors of its page. "Used too fast at" had no effect before.
- The weekly digest never shows an id for a deleted system.
- The pace in an SLO embed turns red at the SLO's own "used too fast at" setting, no longer always at 2.

BREAKING CHANGES:

- `deriveSloSignal` and the system hub report a missed SLO as `degraded` instead of `down`.
- `objectiveLabel` of `@checkstack/slo-common` takes the `{ objective, status }` item instead of the objective.
