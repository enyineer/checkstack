---
"@checkstack/common": minor
"@checkstack/command-common": minor
"@checkstack/command-backend": minor
"@checkstack/ai-backend": minor
---

Settings descriptor model. Plugins describe a settings page once in their `*-common` package with `defineSettingsPage` / `defineSettingsSection` (groups Personal, Organization, Platform; OR-combined gates on a contract procedure, a global rule, a team `manageCapability`, sign-in, team membership or anonymous; fields; deep links `/settings/<page>/<section>#field-<id>`; diacritic-insensitive search) and register it with `registerSearchProvider({ settings })`.

- `command.search` now also returns `type: "setting"` results for a non-empty query.
- New `command.findSettings` agent tool: the settings pages and sections the caller may open, with breadcrumbs, deep links and the AI tools for each section.
- `bun run check:manage-capabilities` now also audits exported settings descriptors (`auditSettingsCapabilities`).
- command-common's contract moved to `rpc-contract.ts` (re-exported, no import change); `search` and `getCommands` declare `ai.exclude` as palette plumbing.
- ai-backend contributes "Finding a setting" and "Managing secrets" guidance.

BREAKING CHANGES:

- `command.search` results can now have `type: "setting"` (new value of the result `type` union). API clients and code that switch exhaustively over the search result type must handle it.
