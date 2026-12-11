---
"@checkstack/notification-backstage-backend": major
---

Backstage reaches people only at a proven Backstage user. People connect once: Sign in with Backstage (static client on Backstage 1.57+ with the New Frontend System, or an experimental Client ID Metadata Document on 1.48+), a catalog suggestion confirmed with a code sent to their Backstage inbox, or a typed user ref confirmed the same way. Suggestions come from the catalog by verified email or by an admin-mapped field (for example an annotation matched to an LDAP account id). The first alert and the recovery use the topic `checkstack.<alert type>`, updates use `checkstack.update` (so `excludedTopics` can keep them out of email), and the collapse key is sent as `scope` so updates refresh one inbox entry. The admin card documents the setup with a version matrix.

Stored configs migrate to v2 on read: `defaultEntityPrefix` becomes `legacyEntityPrefix`, and `oauthClientId`, `oauthClientSecret` and `useClientIdMetadataDocument` are added. User refs people saved keep working.

BREAKING CHANGES:
- The Backstage per-user settings (`entityRef`) are gone; the saved values are imported as connected identities. Connect or change your Backstage user under Settings > Personal > Notifications.
- People who saved no user ref no longer get alerts at a ref guessed from their email. The guess is kept only when the catalog confirms it for their verified email; everyone else gets a suggestion to confirm.
- The strategy no longer declares `userConfig`; its contact resolution is `identity`.
- The static token now also needs `catalog` access (`accessRestrictions`) for suggestions and address checks.
