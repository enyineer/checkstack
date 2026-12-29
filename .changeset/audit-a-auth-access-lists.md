---
"@checkstack/auth-backend": patch
"@checkstack/auth-common": minor
"@checkstack/auth-frontend": patch
---

Permissions and pickers stay complete.

- A plugin that does not load at one start no longer loses the detailed permissions that roles were given for it. They are only removed when the plugin is uninstalled, and the role can still be edited meanwhile without losing them.
- Pickers for systems, health checks and other things show every entry exactly once when you load more, also beyond 500 entries.
