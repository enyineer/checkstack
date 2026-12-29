---
"@checkstack/automation-backend": major
"@checkstack/incident-backend": major
"@checkstack/maintenance-backend": major
"@checkstack/healthcheck-backend": major
"@checkstack/dependency-backend": major
"@checkstack/catalog-backend": major
"@checkstack/integration-jira-backend": major
"@checkstack/slo-backend": major
"@checkstack/oncall-backend": major
"@checkstack/anomaly-backend": major
---

Automations are held to the access of their service account everywhere.

The built-in steps for incidents, maintenances, health checks, dependencies, systems and problems now check that the service account may change the object they work on. An event only starts or resumes an automation when the account may read what the event is about, and conditions treat state it may not read as unknown. An automation whose service account was deleted no longer runs. The failed step, or **Check an event** on the automation, names the missing permission. When the access cannot be read for a moment, the event is tried again instead of being dropped.

BREAKING CHANGES:
- A step fails when the service account may not change the object. Give the account the matching permission, or give its team a role on the object. An object marked private needs the team role.
- An event starts nothing when the service account may not read what it is about, for example one of the systems it names. Give the account read access to them.
- The Jira issue triggers need `integration-jira.search_issues.read` on the service account. Add the permission to search Jira issues to one of its roles.
- An automation whose service account was deleted stops. Pick another account under **Run as**.
- The triggers for a failed health check and for a numeric threshold need read access to the health check as well as the system. The collected `result` is only part of the event when the account may manage the health check.
- The SLO weekly digest trigger needs `slo.slo.read`, and lists only systems and objectives the account may read.
- The on-call changed trigger needs read access to the schedule, and the on-call alert triggers need `oncall.page.read`.
- The problem triggers need what reading the problem needs: the access rule of its kind or a team role on the object it is about, and read access to its system when it has one.
- The triggers for the start and end of a maintenance window need read access to the maintenance as well as its systems.
- The anomaly triggers, and conditions on the state of an anomaly, need `anomaly.anomaly_feed.read`.
- The SLO achievement trigger needs `slo.slo.read`, or a team role on the system.
