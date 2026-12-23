---
"@checkstack/scripts": patch
"@checkstack/updates-backend-api": minor
---

A new plugin's list page uses the list columns every Checkstack page uses: cards on a phone, "Delete" in the row menu and one delete confirmation. The upgrade notice extension point declares that its ids are local, so `createTestPlugin` and `doctor` check them.
