# WP5b status: ai stream

## Changed APIs (old -> new)
- New `@checkstack/ai-backend-api` (extension points, `RegisteredAiTool`, `AiGuidanceSection`, `ToolValidationError`, `aiHooks`, `aiAgentRunnerRef`, `aiSkillResolverRef`, `aiScriptContextCatalogRef`, `resolveScriptContext`). Removed from `@checkstack/ai-backend` (no re-exports); every in-repo caller migrated (codemod over core/ and plugins/, package.json deps fixed, tsconfig references regenerated).
- `aiToolExtensionPoint.register(tool)` -> `register({ tool, aliases? })`; a dotted tool name outside the contributing plugin's namespace throws (AI1, X3b).
- `AiTool` gained `title`, `category`, `icon`, `callAssistant`; `AiToolDescriptor` gained `title`, `category`, `icon` (MCP title uses `title`).
- Call assistant (AI2 / X8-1): `CALL_ASSISTANT_NAMESPACES` and the `/^(test|probe|ask)/` heuristic deleted. `isCallAssistantTool` = `effect === "read" && callAssistant === true`. Contract `ai` block of a read procedure takes `callAssistant: true` (`AiReadTool` in `@checkstack/common`, `AiExposureSchema`, projection). 154 procedures that the old rule reached were flagged by an AST codemod (contract files of 13 `*-common` packages) plus `ai.findTools`.
- Script contexts (WP9): `ScriptContextKind` is an open string; `aiScriptContextExtensionPoint.register({ context })`; `ScriptContextDefinition`; `resolveScriptContext({ definition, bundle })`. healthcheck contributes `healthcheck-script`/`healthcheck-shell` (definitions + `HEALTHCHECK_SHELL_ENV` in `healthcheck-backend/src/ai/healthcheck-script-tools.ts`, wired with a 4-line call in its `index.ts`), automation contributes its two (in `automation-script-tools.ts`). ai-backend holds an owned `ai.scriptContext` registry (duplicate throws naming both, removed on uninstall) served through `aiScriptContextCatalogRef`.
- Skills (AI4, X4): `AiSkillTarget` open id (no `.max(2)`, no enum), contributed `name`/`description` are `Text` (resolved to strings at registration), `version` added. Registry is an owned registry (`ai.skill`, verify mode): duplicate throws naming both, dotted id outside the contributor namespace throws, removed on uninstall. `register({ skill, plugin })`.
- Guidance (AI5): `title: Text`, `order?` (the platform's one ordering name; not `priority`), sorted by order then id; dotted id outside the contributor namespace throws.
- System scope (AI6, X2): `register({ scopes: Record<kind, { read, manage }> })`; owned registry per kind, a second claim throws naming both; `ruleFor({ kind, action })`. `provideSystemDeletions` is untouched for WP5a (it is declared in `ai-backend-api/src/system-scope.ts`, WP5a removes it there and in `core/ai-backend/src/system-scope.ts`; catalog-backend's `register` call was updated to the new `scopes` shape).
- `configRegistryValidatorExtensionPoint` registry (a `WP5: qualify` registry in ai-backend) is now `verify` mode (registry id must be in the contributor namespace; all five in-repo contributors comply).
- Tool registry / guidance registry `WP5: qualify` comments replaced: tool names stay `global` (persisted in memories, skills, conversations; projected tools may be named outside their plugin, e.g. `system.issues`); hand-authored tools are verified by the extension point.
- X10 docs: `.claude/rules/dependencies.md` (the `aiToolProjectionExtensionPoint` reference had already gone; the entry now names the real points and `ai-backend-api`), `developer-guide/ai/tool-registry.md` register signature, plus registering-tools, skills, context-tools, memory, voice (call assistant) and the extension catalog pages (hand-edited, see Not done).

## Migrations
None needed, verified: builtin skill ids were already `<pluginId>.<id>` and live in code; user skills are uuids; `ai_skill.targets` is `jsonb string[]` (open ids fit); tool names are unchanged; script context ids unchanged (conversations echo them); `ai_memory.scope` enum (`user|system`) is unchanged (a new scope kind needs an additive enum value later, the contract is already per kind). No stored id changed, so there is no populated-DB rewrite to verify.

## Guards added
- `scripts/ai-platform-no-contributor-literals.test.ts`: no quoted list of domain plugin ids in `core/ai-backend/src`, no call-assistant allowlist/heuristic, no script-context id table in ai-common / ai-backend index.
- Call-assistant tests: opt-in only, never a write tool even if flagged, no third-party-name dependence.
- `registry-wiring.test.ts`: namespace spoof rejected for tools and guidance; alias; duplicate.
- `skill-registry.test.ts`, `system-scope.test.ts`, `script-contexts.test.ts` (ai-backend), per-plugin `script-contexts.test.ts` in healthcheck-backend and automation-backend, `ai-backend-api/src/script-context.test.ts`.
- `scripts/registry-owned.test.ts` EXEMPT entry for `core/ai-backend-api`.

## Verified
`tsgo -p` clean for ai-backend, ai-common, ai-backend-api, ai-frontend, healthcheck-backend, automation-backend, catalog-backend, dashboards-backend, status-page-backend, telemetry-backend, gitops-backend (as far as ai symbols go; the full `tsgo -b` is red from other packages' in-flight work). `bun run test core/ai-backend core/ai-backend-api core/ai-common core/ai-frontend core/common core/healthcheck-backend/src/ai core/automation-backend/src/ai core/catalog-backend/src/ai core/dashboards-backend/src/ai`: green. `check:ai-surface`, `check:ai-exposure`, `check:api-stability` (ai snapshot unchanged), lint on the ai packages and touched healthcheck/automation files: green. `scripts/registry-owned.test.ts` fails only for other forks' `*-backend-api` packages.

## Considered and accepted
- `AiTransport` (`chat | mcp | automation`) stays closed: a transport is a platform surface that owns an enum column in `ai_tool_calls` and an executor, not a plugin contribution.
- Projected tools may carry a `name` outside their plugin (`system.issues`): the contract author names it, a duplicate throws; only hand-authored tool registration is namespace-verified.
- Tool `title/category/icon` are carried and used for the MCP title; the approval/picker UI consuming them is frontend follow-up (additive).
- Memory scope persisted values stay `user | system` (additive enum change when a second scope kind ships).
- `healthcheck.listCapabilities`, `getCapabilitySchema`, `getScriptContext` and `oncall.listUsableServiceSecrets` were reachable through the old namespace rule and are no longer offered on a call (authoring/secret-name tools, not operational reads); they can opt in later.

## Not done
- The extension catalog (`docs/.../extension-catalog/ai.md`, `all-extension-points.md`) was hand-edited because `generate:extension-catalog` is blocked by other forks' missing JSDoc (`command.searchProvider`, `dashboards.templatePanels`); regenerate it (and `generate:docs-index`) at the end.
- `bun run typecheck` as a whole is red from other packages' in-flight work, not from ai.
