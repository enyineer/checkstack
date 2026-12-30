---
"@checkstack/oncall-common": minor
"@checkstack/oncall-backend": minor
"@checkstack/oncall-frontend": minor
"@checkstack/problems-common": minor
"@checkstack/problems-backend": minor
"@checkstack/problems-frontend": minor
---

An escalation policy can choose which problems start an on-call alert: a minimum
severity and, optionally, only some kinds of problems. The default is every
problem, so existing policies behave as before. A problem that rises to the
minimum alerts at that moment, alerts raised by a person or an automation are
never filtered, and the problem and system pages say when a policy does not
alert. The problem page has a new notice slot, and `listActiveProblems` also
returns the problem's kind, its last escalation and when a person took it.
