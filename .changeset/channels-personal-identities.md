---
"@checkstack/backend-api": minor
"@checkstack/notification-common": major
"@checkstack/notification-backend": minor
"@checkstack/notification-frontend": minor
---

Personal channel identities: a channel that reaches people at their own address in another system (Backstage, a directory account) declares `contactResolution: { type: "identity" }` and a `personal` block on its strategy (`NotificationPersonalChannel` in `@checkstack/backend-api`: the address schema, `describe`, `contact`, `parseInput`, and optional `login`, `directory` and `legacy`). The platform owns the rest:

- An address is only used once it is proven: by signing in to the other system (OIDC code flow with PKCE, ID token checked against the JWKS cached in the shared cache), by a 6-digit code sent there through `coreServices.verification`, or by an admin field mapping the admin vouched for. One address belongs to one person.
- Sign-in works with a static client or with an OAuth Client ID Metadata Document that Checkstack serves at `/api/notification/identity/client-metadata/<strategyId>`; the callback is `/api/notification/identity/callback`. Admins press **Test sign-in** once before people see the button.
- A daily job (and **Sync now**) reads the channel's directory and suggests matches by verified email or by an admin-mapped field to a sign-in account id. Placeholder emails never match; conflicts are listed and get no suggestion. Admins can turn suggestions off. Addresses the directory no longer confirms are paused with a reason.
- Upgrade: addresses saved in the old per-user settings stay active; an address the old release guessed is kept only when the directory confirms it for the person's verified email, otherwise it becomes a suggestion with an in-app prompt. An unreachable directory changes nothing and the job retries.
- **Your channels** shows the address, the suggestion (Turn on, Not me, Later), Sign in, manual entry with a code, Disconnect, and **Email not verified** for channels that use the account email. **Notification routing** gets an Identity block per personal channel: sign-in status and redirect URI, Test sign-in, matching rule, coverage and conflicts, Sync now and Invite people.
- New contract procedures: `getMyChannelIdentities`, `startChannelIdentityCode`, `confirmChannelIdentityCode`, `respondToChannelIdentitySuggestion`, `startChannelIdentitySignIn`, `disconnectChannelIdentity`, `getChannelIdentityAdmin`, `updateChannelIdentitySettings`, `startChannelIdentitySignInTest`, `syncChannelDirectory`, `inviteToChannel`, with an AI guidance section.
- `NotificationPayload` gains `alertType` (the alert type of a `notifyFollowers` call) and `thread.key` (the collapse key).

BREAKING CHANGES:
- `getUserDeliveryChannels` and `getDeliveryStrategies` can return `contactResolution.type` `"identity"`. Clients that switch exhaustively over the type must handle it.
