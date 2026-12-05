---
"@checkstack/ai-backend": minor
"@checkstack/logstream-backend": patch
---

Hardening of the AI tool surface.

- Every contract-projected tool answers to `<pluginId>.<procedureKey>` (kept as an alias when `ai.name` overrides the name), and the `<pluginId>.<procedureKey>` of a `coveredBy` procedure is an alias of its hand-authored tool, so `{{tool:...}}` placeholders resolve in either form. `resolveName` now prefers a real tool name over an alias. The registry gained `addAlias`, `removeAlias` and `listAliases`.
- A procedure whose input is a bare value (`deleteRole(id)`) or `z.void()` is exposed with an object schema (`{ value }` / `{}`) and unwrapped before the call, so every tool input is a JSON object schema as providers and MCP require. This fixes the `auth` delete tools and `pluginmanager.list`.
- `projectResult` now applies to mutate and destructive results as well (executor, headless runner, MCP mutator and the chat auto-apply result the model sees), so a write result can redact one-time secrets. The UI and audit keep the raw result. New exported `shapeResultForModel`.
- New `bun run check:ai-surface` drift guard (also in the PR checks) that builds the real tool set and fails on unresolved placeholders, dangling `coveredBy`, unsafe or duplicate names and non-object input schemas.
- `logstream.setPatternMuted` and `system.issues` no longer name tools in plain text or placeholders inside schema field descriptions.
