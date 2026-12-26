---
"@checkstack/automation-backend": patch
---

Automation target messages and summaries name a plugin-contributed target type by its provider's label instead of its dimension id; a target type no installed plugin provides reads "unknown target type".
