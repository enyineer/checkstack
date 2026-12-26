---
"@checkstack/frontend": patch
---

A fresh install reaches onboarding again. Home rendered before the auth plugin registered and crashed the whole shell when the real access API replaced the startup placeholder; the app now remounts once below a placeholder boundary on that swap.
