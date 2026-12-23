---
"@checkstack/common": major
"@checkstack/backend-api": major
"@checkstack/frontend-api": major
"@checkstack/backend": minor
"@checkstack/ui": minor
"@checkstack/healthcheck-common": major
"@checkstack/healthcheck-backend-api": minor
"@checkstack/healthcheck-execution": patch
"@checkstack/auth-frontend": patch
"@checkstack/signal-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/tips-frontend": patch
"@checkstack/ai-frontend": patch
"@checkstack/template-engine": patch
"@checkstack/ingest-utils": patch
"@checkstack/ai-backend-api": patch
"@checkstack/storage-backend-api": patch
"@checkstack/voice-backend-api": patch
"@checkstack/automation-backend-api": major
---

An installed plugin runs on the platform's own copy of the `@checkstack/*` packages, `zod`, `drizzle-orm` and `@orpc/*`.

Security: before, an installed plugin could bring its own copy, and the platform then did not know which of its settings are secret. Such values were stored in plain text and returned to the browser. Values that were stored that way are encrypted automatically once the platform and the plugin have started. A package that would load another copy is refused.

State that has to be one per process (registries, React contexts, brands) is now shared between copies in the backend and in the browser, and every error about a plugin carries a stable code such as `[CSP410]`, explained on the "Boot rules and errors" page.

BREAKING CHANGES:
- Ids are checked where they are written. `definePluginMetadata`, `defineHook`, `createSlot`, `createExtensionPoint`, `createServiceRef`, `createApiRef`, `defineFieldKind`, `defineOptionsResolver` and `defineConfigRegistry` throw on an id that is not `<pluginId>.<name>`.
- `defineFieldKind` throws when the id exists with another value schema.
- The result viewer kinds are renamed: `tlsCertificateChain`, `dnsRecords` and `sqlResultGrid` to `healthcheck.<same name>`, `browserSteps` to `healthcheck-browser.steps`, `httpSteps` to `healthcheck-http.steps`.
- A hook payload schema that transforms to another type no longer compiles, and emitting a payload the schema rejects is an error in development.
- `DEFINED_ACTION`, `DEFINED_TRIGGER`, `DEFINED_OUTCOME` and `DEFINED_ENTITY_TRIGGER` are strings, so the compiler says `use defineAction()` for a plain object.
- Display-name namespaces of an installed plugin start with its plugin id.
