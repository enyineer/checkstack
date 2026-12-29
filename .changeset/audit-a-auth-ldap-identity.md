---
"@checkstack/auth-ldap-backend": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-common": minor
---

LDAP sign-in recognizes people reliably.

- A person is the same account however they write their name. The **Username attribute** setting now has an effect: its value identifies the person, without regard to letter case. Existing accounts are found and keep working.
- A search filter that matches several people refuses the sign-in instead of trying the first one. If your filter is not unique, make it match a unique attribute.
- With **Create users when they first sign in** switched off, somebody who already has an account can sign in even when their email address in the directory changed.
- The limit on failed sign-ins (LDAP and email) also holds for attempts sent at the same moment. Custom sign-in plugins use `reserveLoginAttempt` and `releaseLoginAttempt` for this; the older procedures still work.
- `upsertExternalUser` accepts `createIfMissing` and `previousAccountIds`.
- A SAML response is accepted once in every server time zone.
