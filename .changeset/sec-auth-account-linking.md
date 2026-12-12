---
"@checkstack/auth-common": major
"@checkstack/auth-backend": major
"@checkstack/auth-frontend": patch
"@checkstack/auth-saml-backend": minor
"@checkstack/auth-ldap-backend": minor
---

Harden account linking:

- **Connect is bound to the browser that started it.** A link intent token alone links nothing. The strategy binds it with the new `bindLinkIntent` service procedure, which checks the starting browser's signed-in session, and passes the bound `{ token, binding }` to `upsertExternalUser`. SAML keeps the binding in an HttpOnly, Secure, SameSite=None cookie between `/saml/login` and the ACS, so SAML Connect needs HTTPS. A Connect never syncs directory roles or profile fields.
- **Link approvals respect delegation.** `decideAccountLinkRequests` and `markEmailVerified` refuse (outcome `forbidden`) a target user who holds access rules the caller does not.
- **Admin-set passwords are retired.** They are removed, with the user's other sessions signed out, when the user gains an external sign-in: an invite link, a Connect, or roles added by directory sync. A password the user changed themselves is kept, and each removal is audited as `admin-set-password-removed`.
- **Email addresses are unique regardless of case.** A migration renames existing case-variant duplicates (audited as `email-deduplicated`) and adds a unique index on `lower(email)`. Lookups are case-insensitive.
- **`auth.explainAccess` hides what the caller cannot read.** It no longer names objects or attached systems the caller cannot read.

BREAKING CHANGES:
- `upsertExternalUser.linkIntent` is now `{ token, binding }` instead of a token string. Call `bindLinkIntent` with the request's `Cookie` header first.
- The outcome enums of `decideAccountLinkRequests` and `markEmailVerified` gain `forbidden`.
