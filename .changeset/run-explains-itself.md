---
"@checkstack/common": minor
"@checkstack/backend-api": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-frontend": minor
"@checkstack/ui": minor
"@checkstack/logstream-backend": minor
"@checkstack/tracestream-backend": minor
"@checkstack/metricstream-backend": minor
"@checkstack/healthcheck-dns-backend": minor
"@checkstack/healthcheck-snmp-backend": minor
"@checkstack/healthcheck-postgres-backend": minor
"@checkstack/healthcheck-mysql-backend": minor
"@checkstack/healthcheck-rcon-backend": minor
"@checkstack/healthcheck-ssh-backend": minor
"@checkstack/healthcheck-redis-backend": minor
"@checkstack/healthcheck-ping-backend": minor
"@checkstack/healthcheck-jenkins-backend": minor
"@checkstack/healthcheck-script-backend": minor
"@checkstack/healthcheck-grpc-backend": minor
"@checkstack/healthcheck-http-backend": minor
---

A failed health-check run now explains itself.

- Each check item has its own name. `CollectorStrategy.describeInstance` names one instance from its config and result (`GET https://api/health`, `“Player <*> joined the game” pattern`, `A example.com`, a script's first comment), implemented by every multi-instance collector. Items that would still read alike are numbered. Tabs, rule groups, the headline and the AI run tools use these names.
- Rules are said in field labels, attributed to their item: `“Player <*> was kicked from the game” pattern: occurrences 1, expected less than 1`. New `explainRun` (healthcheck-common) builds the headline, item names and rule texts; `getRunById` and `getDetailedHistory` return it as the optional `explanation` field, and the run list rows and the rule filter use it.
- The run detail groups rules under their check item when a check has several; a click on the item or a rule selects that item's tab. The headline wraps instead of being cut off.
- The pattern-occurrence collector records the evidence: `pattern`, `lastMatchedLine` (credentials redacted, at most 500 characters) and `lastMatchedAt`. The pattern-metric collector records `pattern`. Older runs still parse and render.
- Run-list rows no longer show a bare "None" for a run without an environment.
- The result viewer's filter box appears only for a large or nested result.
- New helpers: `ruleFailureClause` and `expectedPhrase` (common), `quoteInstanceValue`, `firstScriptLine` and `urlForInstanceName` (backend-api).
