---
"@checkstack/notification-backend": patch
"@checkstack/notification-backstage-backend": patch
"@checkstack/auth-saml-backend": patch
"@checkstack/ui": patch
"@checkstack/navigation-frontend": patch
---

Never deliver a notification to the literal contact "undefined". A user-config channel whose field was never filled (for example a Telegram chat id) is now skipped instead of sent to a stringified missing value. Backstage users who never saved an entity ref are no longer skipped: the Backstage channel falls back to the user's email, so its email-derived entity ref is used.

SAML sign-in no longer turns a null or object attribute value into the text "null" or "[object Object]". Three UI spots with the same pattern are fixed, and a repo-wide guard test forbids `String()` of a possibly-missing value.
