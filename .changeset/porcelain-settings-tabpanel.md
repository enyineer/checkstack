---
"@checkstack/ui": patch
---

Accessibility: `Tabs` buttons carry `id="tab-<id>"` so `TabPanel`'s `aria-labelledby` resolves, and `SettingsPageLayout` wraps a tabbed page's content in the `TabPanel` its tabs point to.
