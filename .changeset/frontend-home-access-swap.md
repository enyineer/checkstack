---
"@checkstack/frontend": patch
---

A fresh install reaches onboarding again. Home rendered before the auth plugin registered and crashed the whole shell when the real access API replaced the startup stub; Home now remounts on that swap, like the route guard.
