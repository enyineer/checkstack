---
"@checkstack/common": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-frontend": minor
"@checkstack/ui": patch
---

Integrate the result viewer with the 1.0 line.

- `defineCollectorResult` types the EXPLICITLY declared assertable fields: a default rule or a `contract.rule({ ... })` on a field that is not declared assertable does not compile, and `AssertableFieldOf<typeof contract>` names the declared fields.
- One rule validator for every path (editor, `validateConfiguration`, `healthcheck.propose`, GitOps `Healthcheck`, create and update): it also rejects an operator that does not fit the field's kind and points to the JSON field for an unknown field.
- `getDetailedHistory` takes `verdictFilter` (`failed` or `transport`) and `failingRuleKey`, applied in SQL, so the runs viewer's verdict and failing-rule filters count and paginate on the server.
- Health-check problem evidence lists only the rules that decided the verdict, tagged when degraded; a degraded verdict opens a warning problem.
- The result viewer's body-parser web worker is bundled again in production builds (its URL keeps the `./` prefix Vite needs).
