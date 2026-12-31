---
"@checkstack/oncall-common": patch
"@checkstack/oncall-backend": patch
"@checkstack/oncall-frontend": patch
---

Keep on-call schedules correct when the clocks or the people change.

- Shifts of 8 or 12 hours (any length that divides a day evenly) hand over at the same times of day in summer and winter.
- Deleting a person no longer changes who is on call now: the running shift stays with the same person, and the others follow in the same order. A deleted team is taken out of escalation policies, also when it was deleted before this version.
- The team that owns a schedule or policy gets a message when a deleted person or team was part of it, including when a rotation has nobody left or a step alerts nobody.
- An override counts from the moment it starts, whatever the time zone of the server.
- After saving a schedule or an escalation policy, the editor treats the saved version as the current one: Discard returns to it, and it no longer asks about unsaved changes.
- Clearing the time zone of a schedule no longer breaks the editor.
