---
"@checkstack/updates-backend-api": minor
"@checkstack/updates-common": minor
"@checkstack/updates-backend": minor
"@checkstack/updates-frontend": minor
"@checkstack/auth-backend": patch
"@checkstack/auth-common": minor
"@checkstack/anomaly-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/script-packages-backend": patch
---

Administrators are told in the app what an upgrade changed for their instance. A single line appears once after the upgrade and leads to the list under Settings > Platform > Updates, section "What changed". Each administrator dismisses it for themselves. Only what affects the instance is listed, and an entry that needs a change in another system, such as an identity provider that sends a new identity at every SAML sign-in, says exactly which.

- New package `@checkstack/updates-backend-api` with `upgradeNoticeExtensionPoint`: a plugin contributes an entry with the release that made the change, a title, a text, a link and an optional condition.
- New procedure `updates.getUpgradeSummary` (platform administrators).
- An instance that was installed on a 1.0 candidate is told only what needs an action, not how 0.x behaved. The new service procedure `auth.hasPeopleFromBeforeAccessModel` tells the two apart.
