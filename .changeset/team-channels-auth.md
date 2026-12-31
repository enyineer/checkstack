---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
---

Team read checks for notification delivery. `auth.filterTeamReadable` returns the objects a team can read through its grants, inherited links and public objects (never through one of its members), and `auth.filterTeamsVouchedByManagers` returns the teams with a current manager who holds a rule. `auth.isManagerOfTeam` also returns the team's name. Results are cached on the shared cache and invalidated on every grant, membership and role change.
