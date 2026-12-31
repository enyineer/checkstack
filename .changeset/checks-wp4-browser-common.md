---
"@checkstack/healthcheck-browser-common": minor
---

The steps field is now declared with the `browserSteps` field kind (`x-field-kind`) through `defineFieldKind`, and every step and locator field is described and bounded so the config passes the registration audit.

Sensitive fills reference `${{ env.NAME }}` (the check's `secretEnv` mapping, like script checks) instead of `${{ secrets.NAME }}`. The `x-editor-kind` key is replaced by the field kind; this package is unreleased, so nothing in the wild breaks.
