---
"@checkstack/auth-common": major
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/ai-backend": patch
---

A new installation starts with registration off: only administrators create accounts until one turns it on under Settings > Organization > Sign-in > Registration. This also covers the first sign-in through GitHub, LDAP or SAML, and the setup page of such a method says so.

An installation that already has users and never saved the setting keeps it on. The first start stores that, so an upgrade changes nothing.

BREAKING CHANGES:

- The default of `registrationSettings` is `{ allowRegistration: false }`. Automated setups of a new installation that rely on open sign-up call `auth.setRegistrationStatus` first.
