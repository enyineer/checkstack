---
"@checkstack/common": minor
"@checkstack/command-common": minor
"@checkstack/command-backend": minor
"@checkstack/settings-frontend": patch
"@checkstack/secrets-backend": patch
---

Settings search finds a page by keywords only known at runtime.

- `searchProviderExtensionPoint` settings contributions take `keywords: () => SettingsKeywordContribution[]` for the plugin's own pages or contributed sections; the palette and `command.findSettings` match them.
- New `command.getSettingsKeywords` query returns those keywords for the pages and sections the caller can open; the Settings search box merges them with the new `applySettingsKeywords` helper in `@checkstack/common`.
- Searching "vault" (or the id or name of any registered secret store) finds Settings > Secrets > Storage again. The words come from the secret backend registry instead of the page descriptor.
