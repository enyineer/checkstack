---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
---

Personal-identity service procedures (phase P2b).

- `notification.listChannelIdentities` (service) returns a channel's active identities (`userId` + address), so another plugin can resolve an address to a Checkstack user.
- `notification.vouchChannelIdentity` (service) stores an admin-confirmed (`vouched`) identity in the same personal-identity store a proven sign-in uses; it is refused when the address already belongs to another user.
