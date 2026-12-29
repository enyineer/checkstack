---
"@checkstack/automation-backend": major
"@checkstack/incident-backend": major
"@checkstack/maintenance-backend": major
"@checkstack/healthcheck-backend": major
"@checkstack/dependency-backend": major
"@checkstack/catalog-backend": major
"@checkstack/integration-jira-backend": major
---

Automations are held to the access of their service account everywhere.

The built-in steps for incidents, maintenances, health checks, dependencies, systems and problems now check that the service account may change the object they work on. An event only starts or resumes an automation when the account may read what the event is about, and conditions treat state it may not read as unknown. An automation whose service account was deleted no longer runs. The failed step, or **Check an event** on the automation, names the missing permission.

BREAKING CHANGES:
- A step fails when the service account may not change the object. Give the account the matching permission, or give its team a role on the object. An object marked private needs the team role.
- An event starts nothing when the service account may not read what it is about, for example one of the systems it names. Give the account read access to them.
- The Jira issue triggers need `integration-jira.search_issues.read` on the service account. Add the permission to search Jira issues to one of its roles.
- An automation whose service account was deleted stops. Pick another account under **Run as**.
