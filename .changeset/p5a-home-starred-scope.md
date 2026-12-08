---
"@checkstack/navigation-backend": minor
---

Contribute Home's "Starred" scope to triage: the systems a user starred in the sidebar (`catalog.system` star targets, in star order). Non-user principals get no Starred scope; a user without starred systems gets an empty one instead of falling back to All.

State and scale: resolved on read from the plugin's own `user_nav_item` table, so every pod returns the same answer; nothing is cached or duplicated.
