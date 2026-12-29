---
"@checkstack/auth-backend": minor
"@checkstack/auth-common": major
"@checkstack/auth-frontend": minor
"@checkstack/automation-backend": patch
---

API applications can be in a team, as the documentation always said. Open the team under **Settings > Organization > Teams and access > Teams** and choose one under **Applications**. The application, and automations that run as it, then have the team's access, on private systems too. New procedures: `addApplicationToTeam` and `removeApplicationFromTeam`; `getTeam` also returns `applications`.

Only somebody who is in every team of an application (or an administrator) can change it, replace its secret or let an automation run as it. Creating an application now needs every permission of the default Applications role.

BREAKING CHANGES:
- `isApplicationBindable` also needs `appTeamIds` and `callerTeamIds`. Pass the `teamIds` of the application and of the caller.
