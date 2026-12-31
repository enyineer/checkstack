---
"@checkstack/frontend-api": patch
---

Fix Home sometimes opening on the Dashboard view with no view switch: the plugin registry now replaces a slot's extension list on every registration instead of mutating it, so components that memoize the list see plugins that register later.
