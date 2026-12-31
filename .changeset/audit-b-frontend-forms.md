---
"@checkstack/ui": minor
"@checkstack/template-engine": minor
"@checkstack/automation-frontend": patch
---

Config forms save what you see:

- Form data bodies keep `{{ }}` templates, and their values are encoded when the request is sent, with the new template filter `urlencode`. A template saved in the form data editor before was sent as plain text: open the step or check and change the body once to repair it. Update your satellites before you change the form data body of a check that runs on them: an older satellite does not know the filter. A body such as `progress=100%` no longer breaks the form.
- The JSON, YAML and XML editors insert template references that exist when the automation runs (`artifacts.x`, not `artifact.x`).
- JSON that does not parse, or has the wrong shape (a number where a text belongs), blocks the save instead of quietly keeping the old value.
- Several ids can be typed with commas into a resource field whose picker is not loaded.
- A choice that depends on another field (a Jira project of a connection) is cleared when you change that field and the new list does not have it.

`JsonField` takes `onInvalid` and `storedSecretPaths`, `DynamicOptionsField` takes `allowsUnlisted`.
