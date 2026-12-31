---
"@checkstack/status-page-backend": minor
---

Status pages follow the systems their widgets show (configuration edge derived from the saved layout through the shared-cache reference index). Reading needs a role on any shown system, editing needs the Editor role on every shown system, and a page showing only private systems is hidden from callers without a team role. Saving a layout that adds a system the caller cannot manage is refused unless they hold the global page manage rule.
