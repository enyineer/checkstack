---
title: Manage sessions and connected apps
description: See every browser and OAuth or MCP client signed in to your account, and revoke any of them immediately.
---

Every way your Checkstack account is signed in is listed in one place: browser sessions (from any sign-in method, such as password, LDAP, SAML or a social login) and the OAuth or MCP clients you authorized, such as Claude Code or opencode. You can revoke any of them, and an admin can do the same for any user. Revocation takes effect at once on every replica of your deployment.

## Review your own sessions

1. Open your profile: click your avatar at the right of the top bar, then **Profile** (`/settings/profile`).
2. Find the **Sessions and connected apps** section (`/settings/profile/sessions` scrolls straight to it).

The section shows two groups:

- **Browser sessions**: one entry per signed-in browser, labeled by browser and operating system (for example `Firefox on macOS`), with its IP address, when it was last active, and when it expires. The browser you are using is marked **This browser**.
- **Connected apps**: one entry per OAuth or MCP client you approved, with the scopes it holds and how long it stays signed in. An app marked **Offline access** holds a refresh token that keeps working after you sign out of the browser you approved it in.

## Revoke a session or an app

Click **Revoke** next to the entry and confirm.

- Revoking a **browser session** signs that browser out. Its next request is rejected, even though the browser still holds a cookie. OAuth tokens that were issued in that browser session and do not have offline access end with it.
- Revoking a **connected app** removes your approval and deletes every access and refresh token the app holds for you. Its next MCP call fails, and refreshing its token fails too. To use the app again, connect it again and approve it on the consent screen.
- **Sign out** on the entry marked **This browser** signs you out here and returns you to the sign-in page.

## Sign out everywhere else

Click **Sign out of all other sessions** and confirm. This signs out every other browser session and revokes every connected app, including apps with offline access. The browser you are using stays signed in.

> [!TIP]
> If you think your password or a device was compromised, change your password first, then use **Sign out of all other sessions**. A password reset through **Forgot password** does more: it signs out every browser session, revokes your personal access tokens and disconnects your AI tools.

## Manage another user's sessions (admins)

You need `auth.users.manage` (part of the admin role).

1. Open **Settings > Organization > Teams and access > Users** (`/settings/access/users`).
2. Click the sessions icon in the user's row.
3. Revoke single entries, or click **Sign out everywhere** to end every browser session and connected app of that user.

Signing a user out does not lock them out: they can sign in again unless you also remove their account or roles.

## Remove an OAuth client for everyone (admins)

You need `auth.strategies.manage`. Open **Settings > Organization > AI tools** (`/settings/ai-tools`). The **Connected clients** table lists every registered client with the number of users connected through it and when it was last used. Deleting a client signs it out for every user and removes its registration; it has to register again to reconnect.

## Example: revoke over the REST API

The same actions are procedures on the [REST surface](/checkstack/user-guide/reference/public-rest-api/). They act on the signed-in user, so call them with your browser session cookie (application API keys are not users and are refused, and so are personal access tokens and connected apps):

```bash
# List your own sessions and connected apps
curl -s "https://checkstack.example.com/rest/auth/listMySessions" \
  -H "Cookie: $CHECKSTACK_SESSION_COOKIE"

# Sign out of everything except the session making this call
curl -s -X POST "https://checkstack.example.com/rest/auth/revokeAllMyOtherSessions" \
  -H "Cookie: $CHECKSTACK_SESSION_COOKIE" \
  -H "Content-Type: application/json" \
  -d '{"includeOAuthClients": true}'
```

For token lifetimes and how clients connect, see [Connect an AI client over MCP](/checkstack/user-guide/guides/connect-an-mcp-client/).
