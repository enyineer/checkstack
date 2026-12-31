---
"@checkstack/backstage-backend": patch
---

Add migration `0004_dedupe_synced_teams`: delete the empty duplicate teams the old automatic team sync created (same name, trimmed and case-insensitive, among names the import manages). The oldest team of a name is kept; a duplicate that has members, managers, grants, owned resources, team channels or follows, a call flow or an escalation target is kept and logged. The binding of a deleted team moves to the kept team.
