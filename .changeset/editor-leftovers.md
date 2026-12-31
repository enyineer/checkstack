---
"@checkstack/ui": minor
"@checkstack/telemetry-frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/ai-backend": patch
---

Polish the remaining editor and dialog error handling.

- `SchemaForm` takes an optional `formId`, set as the `id` of its `<form>`. A submit button outside the form (a dialog footer with `saveBar="none"`) submits it with `<Button type="submit" form={formId}>`, running the form's validation, and Enter in a single-line field submits as in any form.
- The shared create-stream dialog (log, metric and trace streams) submits through `formId` instead of a manual Enter handler.
- Adding a user no longer shows a failure toast on top of the inline error in the dialog.
- Rotating a secret and saving its rotation policy show a failure inside the dialog instead of a toast; the error clears when the dialog closes.
- The GitOps provider editor's blockers jump to the nested field that is invalid (or its nearest rendered parent) instead of the top-level field.
- The docs index reflects the `formId` note on the forms and fields page.
