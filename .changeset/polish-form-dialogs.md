---
"@checkstack/auth-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/satellite-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/telemetry-frontend": major
"@checkstack/dashboards-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/ai-frontend": patch
"@checkstack/triage-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/ai-backend": patch
---

Polish the small form dialogs so they read and behave alike: Add user, New application, Add secret (plus rotate and rotation policy), Add / Edit satellite and Rotate satellite token, the New log / metric / trace stream dialogs, New pattern, New dashboard and Dashboard settings, Add / Edit group, the AI skill editor, New wall link and Check an event.

- Every dialog has a one-line description, labels tied to their inputs, helper text on non-obvious fields and focus on the first field.
- The primary button names the action ("Create stream", "Add secret", "Create wall link", "Apply settings") and is disabled only while the request runs. Pressing it with something missing shows the reason inline next to the field instead of a dead button.
- Enter submits (Ctrl or Cmd + Enter in the event checker's JSON box). Cancel is a ghost button left of the primary.
- Server errors (a duplicate name, a refused create) show inside the dialog instead of only as a toast.
- Dialogs whose height changes while open are pinned to the top (`anchor="top"`), and widths use the `size` prop.
- The AI skill editor moved from an inline card at the top of the page into a dialog, so editing a skill from its details opens in place.
- The three create-stream dialogs are now one shared dialog, so they look the same.

The `@checkstack/ai-backend` docs index reflects the updated wall-link guide (the submit is now "Create wall link").

BREAKING CHANGES:
- `@checkstack/telemetry-frontend` no longer exports `CreateStreamForm` / `CreateStreamFormProps`. Use the new `CreateStreamDialog` (`CreateStreamDialogProps`), which renders the whole create dialog (title, owner team, details form, inline server error and footer) for a stream kind.
