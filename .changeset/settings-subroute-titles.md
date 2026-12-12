---
"@checkstack/frontend-api": patch
"@checkstack/settings-frontend": patch
"@checkstack/ui": patch
---

Settings sub-routes keep their own title. A page under a settings page that is not one of its sections (for example `/settings/plugins/install`, `/settings/plugins/events` or `/settings/integrations/<provider>`) showed the parent page's title and description, so the plugin install wizard read as "Plugins" and a provider's connections page lost the provider name. `SettingsPageView` gains an optional `subRoute` flag, set by the settings shell, and `SettingsPageLayout` then shows the title and description the sub-page passes.
