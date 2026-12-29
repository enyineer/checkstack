---
"@checkstack/auth-backend": patch
---

A session ends when its browser is no longer used. The check of an open connection and ordinary API calls extended the session without telling the browser, so the session of a forgotten tab never ended and the sign-in cookie of an active one was not renewed. Loading a page or returning to the tab now renews both together.
