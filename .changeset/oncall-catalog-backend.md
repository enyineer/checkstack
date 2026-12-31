---
"@checkstack/catalog-backend": major
---

On-call is no longer derived from a contact label. The catalog's "You are on call for X" My tasks source (id `catalog`, resolved from user contacts labelled "On-Call") is removed; the oncall plugin contributes the same task kind from real schedules (source id `oncall`).

BREAKING CHANGES:
- A system contact labelled "On-Call" no longer makes its user the on-call person. On upgrade the oncall plugin migrates such contacts into native schedules, so nobody loses their task; contacts added with that label afterwards need a schedule.
- The triage task source with id `catalog` no longer exists. Anything that referenced it by id must use `oncall`.
