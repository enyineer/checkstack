---
"@checkstack/auth-common": major
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/auth-saml-backend": patch
"@checkstack/auth-ldap-backend": patch
---

Let the owner of an existing account approve a link request themselves with a code.

When a new LDAP, SAML or GitHub sign-in matches an existing user's email, the "Waiting for approval" page offers "Send me a code". It does so only if that account has a confirmed channel: a verified email that is not a placeholder, or a linked chat account. The code is never sent to an address the identity provider asserted.

Entering the code in the same browser:
- connects the sign-in;
- signs the user in;
- marks the request approved by `owner`;
- writes a `link-request-approved-by-owner` identity audit event.

The browser is identified by the HttpOnly `checkstack_link_flow` cookie, which lasts 30 minutes. Codes come from the platform verification service (purpose `auth.link-identity`): they last 10 minutes and get the service's attempt lock and request limits.

Every code message offers "This wasn't me" (`/auth/link-requests/:requestId/not-me`). It denies the request, voids the code and records a `link-request-reported-not-me` audit event. Without a confirmed channel, the request waits for an administrator as before.

Also added:
- Anonymous procedures `getPendingLinkByCode`, `sendLinkCode` and `confirmLinkCode`, identified only by the flow cookie.
- `getMyLinkRequest` and `reportLinkRequestNotMe`, open only to the user the request targets.
- Table `auth_account_link_flows`, which stores only hashed tokens.
- Extension point `linkCodeChannelExtensionPoint` in `@checkstack/auth-backend`, through which notification channels are contributed.
- `linkPendingResponse`, for auth strategies.

BREAKING CHANGES:
- `upsertExternalUser` (service) now returns a union on `outcome`:
  - `{ outcome: "signed-in", userId, created, linked }`, or
  - `{ outcome: "link-pending", linkFlowToken }`.
- A pending link request no longer throws `FORBIDDEN`. Answer it with `linkPendingResponse({ linkFlowToken, baseUrl })` from `@checkstack/auth-backend`, and do not create a session.
- A denied request still fails with `FORBIDDEN`.
