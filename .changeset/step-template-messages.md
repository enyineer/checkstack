---
"@checkstack/scripts": patch
---

The template for a plugin with its own call step takes the call's built-in texts from `@checkstack/voice-backend-api` in its test, so a text added later no longer breaks its type check.
