---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
"@checkstack/automation-backend": patch
"@checkstack/auth-backend": patch
---

Direct messages respect the channels and quiet hours of the person.

- A direct message no longer goes to a channel the person switched off.
- The automation steps "Send notification" and "Notify user" also keep to the person's quiet hours and digests, as their help text already said. A message that waits counts as delivered and is marked `held` in the result.
- A password reset link only goes to the email address of the account and to channels the person confirmed as theirs, not to an address that was typed in.
- One channel with broken settings no longer stops the message on the other channels.
- Personal channel settings are checked when they are saved.

For plugin authors: `sendTransactional` takes `delivery`: `direct` (default), `scheduled` or `account`.
