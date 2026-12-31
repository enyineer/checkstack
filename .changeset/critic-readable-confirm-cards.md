---
"@checkstack/ai-common": minor
"@checkstack/ai-backend": minor
"@checkstack/ai-frontend": minor
"@checkstack/healthcheck-backend": patch
---

AI confirm and applied cards are readable. Instead of the raw payload (ids,
`strategyId`, an empty `config`, an escaped YAML string) every card shows rows
such as "Type: HTTP", "HTTP request > URL: https://..." and "Assigned to:
Checkout API"; the raw JSON is behind a "Raw" toggle.

- `@checkstack/ai-common`: `AiProposalPreview.details` and `AiPreviewDetail`,
  `buildPreviewDetails` / `collectResourceIds` (rows from a payload and its
  input JSON Schema), and an optional `details` on the `proposeTool` result.
- `@checkstack/ai-backend`: every proposal carries `details`. A tool's own rows
  win; for every other mutate tool (projected ones included) they are derived
  from the payload, with resource ids resolved to names as the calling user.
- `@checkstack/ai-frontend`: the confirm and applied cards render the rows.
- `@checkstack/healthcheck-backend`: `healthcheck.propose` lists the check's
  type, interval, each collector's settings, rules and the assigned system by
  name. It also rejects a draft that would probe nothing: a strategy config key
  the current schema does not declare (the HTTP strategy's old `config.url` was
  silently dropped by the v1 migration, creating a check with no target) and an
  HTTP draft without its request collector.
