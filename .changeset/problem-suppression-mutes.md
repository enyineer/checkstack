---
"@checkstack/incident-backend": minor
"@checkstack/maintenance-backend": minor
"@checkstack/problems-backend": minor
---

Incident and maintenance suppression silence problems by "you hear the end of what you heard the start of".

- An active incident (`incident.suppression`) or in-progress maintenance window (`maintenance.window`) with Suppress notifications is a problems mute source. A problem that opens while one covers its system is silent for its whole life; if it is still open when the silence ends (resolved, completed, suppression off, system removed, deleted) it sends exactly one "still open". A problem announced before the silence keeps its "recovered"; its escalations during the silence are skipped. A check flapping during an incident no longer sends anything, and the old behaviour where a per-message check let "recovered" through without its "opened" is gone.
- Problems silenced by an incident are linked to it in the same transaction, so the incident lists them and its timeline shows their lifecycle.
- Mutes are asked again on every incident change (lifecycle hook, once per cluster), after every maintenance broadcast, and by the minutely problems sweep. `ProblemMuteSource.mutedFor` returns `{ id, label? }`, a source may declare a `linkType`, and `ended` leaves problems the same mute still covers untouched. One outbox drain now sends every queued message of a problem in order.
- New `@checkstack/problems-backend/testing` harness (real engine, store and outbox with a controllable clock) for plugins that contribute kinds, link types or mute sources.
- The stored `suppress_notifications` flags stay the source of truth, so no settings data is migrated or lost.
