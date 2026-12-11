---
"@checkstack/status-page-common": minor
"@checkstack/status-page-backend": minor
"@checkstack/ai-backend": minor
---

Agents build and edit status pages through `statuspage.propose`.

- `statuspage.listWidgetTypes` now serves a complete `exampleConfig` and the `resourceFields` (resource-id fields with their type) for every widget type. `defineWidgetType` takes an optional `example`; the built-in content widgets declare one.
- `statuspage.propose` validates the whole draft (title, slug, slug in use, unknown widget types, invalid configs, unreplaced id placeholders) with every issue at once, shows a before -> after diff for an edit, and applies through `createStatusPage` / `updateStatusPage` with the same authorization. The generated `statuspage_createStatusPage` / `statuspage_updateStatusPage` tools are replaced by it; a forward-only ai-backend migration rewrites the old names in stored memories, skills and conversations.
- New guidance section `statuspage.pages` ("Building status pages").
- ai-backend: new `integration.connections` guidance section, `deriveTeamGate` is exported for hand-authored tools, and the MCP task guide index is shorter so the instructions stay under the 4096-character client limit.
