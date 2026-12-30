---
"@checkstack/secrets-common": patch
"@checkstack/secrets-backend-api": minor
"@checkstack/integration-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/notification-frontend": patch
---

A saved secret is no longer used with a new address. Changing where a
connection, a notification channel or a team channel points now asks for its
stored secrets again, on save and on test, and the form shows this at the secret
field. Saving unchanged settings works as before.

The assistant's confirm card for a team channel now says when the address
changes, also when the shown destination reads the same. The notification
settings switch shows the saved state after a failed change, and the channel
matching form no longer stays unsaved after saving.
