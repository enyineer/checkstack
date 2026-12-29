---
"@checkstack/outbound-proxy-frontend": patch
"@checkstack/ui": patch
"@checkstack/backend-api": minor
"@checkstack/common": minor
---

You can see that an outbound proxy is stored, and remove it. After saving, the address with its password leaves the form and the page no longer says "Unsaved changes". An emptied "Bypass proxy for" list is saved as empty.

For plugin authors: the read procedure of settings that have a secret field also returns `storedSecretFields`, the names of the secrets that hold a value. Pass it to `SettingsForm`, which then offers to keep, replace or clear each one.
