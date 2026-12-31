---
"@checkstack/notification-backend": patch
"@checkstack/notification-common": patch
"@checkstack/notification-frontend": patch
---

The stored address of a team channel follows the current list of secret fields.

The channel's own copy of the address loses a field that became secret, and the full address is encrypted without a save. A stored secret can now be removed from an address: the removal in the edit form is applied, picking a channel from the list removes the webhook URL of the old destination, and the API and AI tools send `null` for it.
