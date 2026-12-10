---
"@checkstack/common": major
"@checkstack/backend-api": major
"@checkstack/automation-backend": major
"@checkstack/ai-backend": major
---

Branded ids, `defineHook`, entity-driven triggers, framework-enforced GitOps lock and kinds registered in `register()`.

BREAKING CHANGES:
- `createHook` is removed. Use `defineHook({ id, payload })` from `@checkstack/common`: the payload is a zod schema, so the type and the runtime check are one definition. Hook ids are unchanged.
- `ArtifactTypeId`, `EntityKind` and `ToolName` are branded. Mint them with `defineArtifactType`, `defineEntity` and the tool registry; a plain string no longer type-checks. `produces` and `consumes` of an action take artifact type definitions (not strings), and `registerResource({ inherits: { parent } })` takes the parent resource definition. Persisted ids and tool names are byte-identical.
- `defineEntity` takes `triggers` and `toPayload`; the extension point registers each trigger and derives the Stage-1 routing ids from the entity change. `registerChangeDeriver` and hand-written entity-driven trigger setups are removed. Trigger ids are unchanged (`${pluginId}.${id}`).
- The AI tool registry is keyed by `ToolName`: `getTool`, `hasTool` and `unregister` take one, `resolveName` returns `ToolName | undefined`. Use the new `registry.findTool(anySpelling)` to resolve a name from outside.
- GitOps lock: declare `gitops: { kind, idParam }` in a procedure's `meta`; the RPC pipeline rejects a write on a GitOps-managed object with FORBIDDEN before the handler runs. Hand-written `enforceNotGitOpsLocked` checks and the `GitOpsApi` client they used are removed. New `coreServices.gitopsLock`, `GitOpsLockService` and `assertNotGitOpsLocked`.
- GitOps kinds are registered in `register()`. New `createLateBound({ what })` holds what `init` builds (a service, a database) for the kind's lazy accessor.
- Every backend uses one shared drizzle config and `checkstack-migrate-generate` for `bun run generate`; the per-package `drizzle.config.ts` is removed. Migration folders are unchanged.
