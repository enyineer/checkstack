---
"@checkstack/common": major
"@checkstack/ai-backend": major
---

`operationType` is derived from `ai.effect`, and a mutate or destructive `ai` block now generates the AI mutation tool.

`proc()` resolves `operationType` (read -> query, mutate/destructive -> mutation) and stores it, so the REST verb, the SDK, the API snapshots and the frontend hooks are unchanged. A mutate/destructive procedure gets a generated tool: a dry run that validates the input against the procedure schema (every issue at once), a readable confirm card shaped by the optional declarative `ai.preview`, then the call as the user with the procedure's own access rules.

BREAKING CHANGES:
- `ai: { coveredBy: "<tool name>" }` is removed. Use `ai: { handTool: <AiToolRef> }` with a ref from `defineAiToolRef` (declared in the owning `*-common` package and named by the backend when it registers the tool).
- `operationType` is no longer written next to an `ai.effect`; a value that contradicts the effect is a type error. It stays required for `ai: { exclude }`, `ai: { handTool }`, `service` and `anonymous` procedures, and for a read that must be a `POST`.
- `ProcedureMetadataBase.operationType` is optional on the type (the resolved value is always present at runtime); `proc()` takes `ProcedureMetaInput` and returns the resolved metadata.
- `AiProcedureExposure` is `AiReadTool | AiWriteTool | { exclude } | { handTool }`.
- ai-backend: `danglingCoveredBy` on the contract tool sync report is `danglingHandTools`; `collectContractExposures` returns `handTools` instead of `coveredBy`.
