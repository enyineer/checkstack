---
"@checkstack/problems-backend": minor
"@checkstack/maintenance-backend": patch
"@checkstack/incident-backend": patch
---

The problem timeline names what silenced a problem ("Opened while silenced by the maintenance window \"DB upgrade\"") instead of the internal mute kind id ("maintenance.window"). Mute sources take an optional `noun` ("maintenance window", "incident") that, with the label `mutedFor` returns, makes the note.
