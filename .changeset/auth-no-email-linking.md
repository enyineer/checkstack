---
"@checkstack/auth-backend": minor
"@checkstack/auth-common": minor
"@checkstack/auth-frontend": minor
"@checkstack/backend-api": minor
"@checkstack/auth-ldap-backend": minor
"@checkstack/auth-saml-backend": minor
---

Sign-ins are never linked to an existing user by email. An LDAP, SAML or GitHub identity that is not connected yet but whose email belongs to an existing user creates an admin-approved link request (Settings > Organization > Teams and access > Link requests); users connect further sign-in methods themselves under Settings > Profile > Sign-in methods (OAuth via `linkSocial`, SAML via RelayState, LDAP via the connect form). Users an admin created who never signed in are connected on their first sign-in. Email addresses become verified when the identity provider asserts the stored address (never for `@ldap.local` placeholders), and admins can mark them verified (single and bulk). Approvals, denials, connects and verifications are recorded in an identity audit log. Disabling a sign-in strategy is refused when no administrator could sign in afterwards, and `bun run auth:break-glass` re-enables password login or approves a link request from the command line.

BREAKING CHANGES:
- `linkExistingAccountsByEmail` is removed from the LDAP (config v5) and SAML (config v4) strategy configs; stored configs are migrated and the field dropped.
- `upsertExternalUser` no longer accepts `linkExistingAccountsByEmail` and fails with `FORBIDDEN` when it creates a link request. Pass `linkIntent` from a Connect and `emailIsPlaceholder` for a synthesized email; the output adds `linked`.
- GitHub (better-auth) no longer links an OAuth account to an existing user implicitly.
- `getEnabledStrategies` returns the new required field `supportsConnect`; `getUsers` returns `emailVerified` and `invitedPending`; `getCurrentUserProfile` returns `emailVerified` and `emailIsPlaceholder`.
- `updateStrategy` fails with `PRECONDITION_FAILED` when disabling a strategy would lock every administrator out.
- `AuthStrategy` gains an optional `supportsLinkIntent`.
- `@checkstack/auth-ldap-backend` exports `ldapConfigV5` and `ldapStrategy` instead of `ldapConfigV4`; `@checkstack/auth-saml-backend` exports `samlConfigV4` and `samlStrategy` instead of `samlConfigV3`.
