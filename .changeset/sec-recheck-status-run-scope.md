---
"@checkstack/healthcheck-common": patch
"@checkstack/healthcheck-backend": patch
---

Run history (`getHistory`) and run stats (`getRunStats`) no longer refuse a team-grant holder who lacks the global `healthcheck.status` rule. The read is authorized in the handler (`status-run-scope.ts`): with a `systemId` it decides like `parent` on the system; without one, a caller with neither the rule nor any team grant on a system or check gets a 403, and everyone else gets only the rows they may read (systems or checks they hold a grant on, filtered in SQL before paging so `total` is right). Input and output are unchanged.
