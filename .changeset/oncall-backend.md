---
"@checkstack/oncall-backend": minor
---

New plugin: on-call schedules, rotations, overrides, escalation policies and attachments to systems, groups and teams.

State and scale: everything lives in Postgres tables owned by the plugin (`schedules`, `schedule_layers`, `layer_participants`, `schedule_overrides`, `escalation_policies`, `escalation_levels`, `escalation_level_targets`, `attachments`); every read resolves from them, so every pod answers the same. Shifts of an external schedule are cached on the shared platform cache for one minute, never in process memory. Nothing is duplicated: the owning team is a relation tuple in the auth plugin.

The first migration turns every system with user contacts labelled "on call" into a native schedule with one always-on layer (all of those people on call together), a one-level escalation policy and a system attachment. Contacts are not touched; the migration is a no-op on a fresh database and verified on a populated one against the real catalog migrations.

The plugin contributes the "You are on call for X" My tasks source (moved from the catalog; it now reads schedules, not contact labels), cleans up after deleted systems, groups, teams and users, and registers a welcome-tour chapter and command-palette entries.
