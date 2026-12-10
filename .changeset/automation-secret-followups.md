---
"@checkstack/automation-backend": patch
"@checkstack/automation-common": patch
"@checkstack/integration-webhook-backend": patch
"@checkstack/secrets-backend": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/gitops-common": minor
"@checkstack/gitops-backend": patch
"@checkstack/common": minor
"@checkstack/ui": patch
---

Harden stored automation step credentials.

- Changing a step's destination (the **Send webhook** step's URL) while keeping its stored secret now needs the global automation manage permission or `secrets.secret-reference.operate`; otherwise re-enter the secret. This matches the health-check rule and shares its walk (`scanDestinationSecretScope` in `@checkstack/secrets-backend`).
- A GitOps `Automation` spec with a literal secret value is still applied, but its sync status shows a warning to move the value to a `${{ secrets.<name> }}` reference. Kinds can report such warnings with the new optional `context.addWarning`.
- Secret form fields show a stored secret as **Stored secret** with **Replace** and **Clear** instead of the internal marker (`isStoredSecretMarker` in `@checkstack/common`).
- The AI assistant is told to keep stored-secret markers as they are and to use secret references instead of literal tokens.
