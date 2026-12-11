---
"@checkstack/settings-frontend": patch
---

The settings nav lists plugin pages placed under a settings section by their route (`ia.parent: IaNodes.settingsPlatform`, ...), linking to the page's own path. A plugin scaffolded with `create-checkstack-plugin` puts its page there, and it had no entry anywhere, including after a runtime install.
