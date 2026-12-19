---
"@checkstack/common": patch
"@checkstack/ui": patch
"@checkstack/notification-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/automation-backend": patch
---

Fix test and result surfaces found in a browser pass.

- `extractErrorMessage` never returns a blank string. An error with an empty message (an SMTP connect refused on both `::1` and `127.0.0.1`) now falls back to its inner errors, cause or code, so a failed notification test shows why.
- The notification channel card shows a failed test even when the channel returns a blank error.
- Telemetry "Test connection" hides its verdict once the tested config is edited.
- The pattern builder labels its samples "Example matches (3 of 6)" when there are more matches than samples.
- Result viewer headers wrap the summary onto its own line in a narrow panel instead of truncating it to one letter.
- A templated JSON body (`{ "title": {{ x | json }} }`) reopens in the JSON editor, not as plain text.
- "Test this step" is shown for actions with a multi-type body, such as the webhook.
- `createAutomation` and `updateAutomation` reject a step config that breaks its action's schema, listing every issue, as `validateDefinition` reports it.
