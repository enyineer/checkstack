---
"@checkstack/ai-backend": minor
"@checkstack/ai-common": minor
---

AI tools are now auto-projected from contract `ai` metadata and run through one transport-agnostic executor.

BREAKING CHANGES (ai-backend): `aiToolProjectionExtensionPoint`, `deferredProjectionExecute` and `ProjectToolInput.execute` were removed, together with the exposedProjections routing, the chat `ChatReadInvoker` and the MCP `McpToolInvoker`. Declare `ai: { effect, description }` (or `exclude` / `coveredBy`) on the contract procedure instead. `createChatService` no longer takes `readInvoker` / `readRouting`; the MCP request handler now takes `registry`, `resolver` and an `executor`.

- `executeTool` is the single executor for chat reads, propose/apply, auto-apply, the headless agent runner and MCP. It always runs as the user. Projected mutate/destructive tools get a generic zod-validating `dryRun`.
- `RegisteredAiTool` gained `transports?` and `core?`; `resolveTools` / `isAllowed` accept a `transport` filter. `ai.askOperator` is chat-only; the docs tools, `system.issues` and `ai.searchMemory` are core.
- New core read tool `ai.findTools`. Chat and headless runs start with core tools only and activate discovered tools via `prepareStep` / `activeTools`; activation is persisted on the conversation (new migration `0010_robust_wildside` adds `ai_conversations.activated_tools`).
- New `aiGuidanceExtensionPoint.contribute({ id, title, body, tools })` and `buildGuidanceSections({ principalTools })`. `{{tool:...}}` placeholders resolve in guidance and tool descriptions; an unresolvable placeholder is a validation error.
- ai-common: `AiTool` / `AiToolDescriptor` gained `transports` and `core`, new `find-tools` schemas, and the ai contract now declares `ai` exclusions.
