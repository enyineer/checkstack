---
"@checkstack/auth-frontend": patch
---

The "waiting for approval" page after a sign-in that matched an existing account no longer reads "Authentication error" with a red alert: it says the sign-in worked and is waiting, as an info alert, above "Send me a code". Connecting LDAP (a form strategy) under Settings > Profile > Sign-in methods now refreshes every profile query, so the email's "Not verified" badge updates when the directory verified the address, without a reload.
