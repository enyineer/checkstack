---
"@checkstack/healthcheck-common": patch
"@checkstack/healthcheck-backend": patch
---

`getAggregatedHistory` is now scoped on its system (`parent` on `catalog.system`, like the other per-system status reads) instead of `by: "id"` on `configurationId` under the standalone `healthcheck.status` rule, which checked configuration ids against a type no grant is keyed on. A team-grant holder on the system can now read the chart, a team-private system is protected, and a team-private check additionally needs a grant on it (the same rule as run history). The input and output are unchanged.
