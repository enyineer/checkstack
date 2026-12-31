---
"@checkstack/frontend": patch
---

Register frontend plugins that contribute only settings pages or sections, or only legacy redirects. The plugin loader ignored them, so the Cache section was missing from Settings > Queue and cache (the page showed no section tabs and `/settings/queue-and-cache/cache` had no Cache content).
