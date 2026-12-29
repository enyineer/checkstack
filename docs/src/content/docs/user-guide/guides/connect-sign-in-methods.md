---
title: Connect sign-in methods
description: Add GitHub, SSO or LDAP to your account, approve link requests yourself or as an admin, verify emails and recover from a sign-in lockout.
---

Checkstack never connects a sign-in to an existing account because the email address matches. Whoever controls a directory or identity provider entry with your email would otherwise become you. Instead you connect each sign-in method yourself while signed in, you (with a code) or an administrator approve the cases where a new sign-in matches an existing email, and a break-glass command re-opens password login if every administrator is locked out.

## Connect a sign-in method

1. Sign in with the method you already use.
2. Open your profile: click your avatar at the right of the top bar, then **Profile**, and find **Sign-in methods** (`/settings/profile/sign-in-methods`).
3. Next to the method you want to add (GitHub, SAML, LDAP, ...), click **Connect**.
4. Complete the sign-in at the provider. For LDAP, enter your directory username and password in the form that opens.

You return to the same section and the method is listed as connected. From then on either method signs you in to the same account. A connect request is valid for 10 minutes and works once, and only in the browser session that started it: Checkstack checks your session cookie when the provider sign-in starts, so a Connect link opened in anyone else's browser is refused. SAML keeps that check in a short-lived HttpOnly cookie across the round trip to the identity provider, which browsers only send over HTTPS, so SAML Connect needs Checkstack served over HTTPS. The cookie also pins the ID of the sign-in request Checkstack sent, and the Connect completes only with the assertion the identity provider issued for that request.

A Connect only adds the sign-in method. It never changes your roles, groups, name or email, even when the provider would sync them at a normal sign-in.

> [!NOTE]
> If the external account is already connected to a different Checkstack user, the connect is refused. Ask an administrator to remove it from that user first.

## What happens when an email matches

When someone signs in with an external identity that is not connected to anyone yet and its email belongs to an existing user, Checkstack does not sign them in. It creates a **link request** and shows "Waiting for approval" with a pointer to the Connect flow above. Nothing is linked and no session is created until the request is approved, either by the owner of the existing account with a code (below) or by an administrator.

Two cases link without approval:

- **Connect.** The user started it while signed in (see above), unless the account still runs on a password an administrator set (see below).
- **Invited users.** An administrator created the user and they never signed in. Their first sign-in through any method connects that method. After the first sign-in the account is no longer "invited".

### Admin-set passwords end at the takeover

A password an administrator set when creating a user is a shared secret: the administrator knows it. Until the real person takes the account over, Checkstack treats everything done with that password as possibly done by someone else: every session, a password changed from such a session, personal access tokens, OAuth (MCP) grants and OAuth clients registered by the account.

The account is taken over when:

- an invited user's first external sign-in (LDAP, SAML, GitHub, ...) connects that method,
- a link request onto the account is approved, by an administrator or by the owner with a code,
- a directory sign-in adds roles to the account.

At the takeover Checkstack revokes all of it: the password and any other sign-in method except the one taking over, every session, every personal access token, every OAuth grant, and it disables the OAuth clients the account registered. It records `admin-set-password-removed` in the identity audit log with what was revoked. Changing the password does not end this state, because the session that changes it came from the administrator's password. After the takeover you can set your own password with **Forgot password** only if an administrator turned on **Allow password for provider users** (see [Password reset and registration](/checkstack/user-guide/reference/authentication-strategies/#password-reset-and-registration)).

While the account still runs on the administrator's password, **Connect** is refused: sign in with the new method from the sign-in page instead, and an administrator (or you, with a code) approves the link, which is the takeover.

## Approve it yourself with a code

If the existing account is yours, you do not need an administrator. The "Waiting for approval" page offers **Send me a code** when your existing account has a channel it confirmed before:

- its email address, if it is **verified** (see [Email verification](#email-verification)) and not a placeholder such as `jdoe@ldap.local`, or
- a chat account you linked to Checkstack, for example Microsoft Teams, or a Telegram or Webex account you linked with a code.

The code never goes to the address the new sign-in asserted, only to a channel the existing account already proved. Email addresses are shown masked (`j•••@acme.com`).

1. Pick the channel if there are several, and click **Send me a code**.
2. Open the message. It names the sign-in exactly, for example "Someone signing in with SAML 'Corp IdP' as "jdoe" (Jane Doe, jane@acme.com) wants to connect to your Checkstack account".
3. Enter the 6-digit code on the same page, in the same browser, and click **Confirm**.

The sign-in method is connected to your account, you are signed in, and the request is marked approved by `owner` in the identity audit log. A code is valid for 10 minutes and works once; after 5 wrong codes it is locked and you request a new one. One account may request 5 codes per hour and one request receives at most 3. The waiting page works for 30 minutes and only in the browser that started the sign-in.

An account still on a password an administrator set (see above) is offered only its verified email address: chat accounts linked from that password do not prove the real person. Entering the code takes the account over like an administrator approval.

If the existing account has no confirmed channel, the page says so and the request waits for an administrator.

> [!CAUTION]
> Never share the code. Whoever enters it signs in to your account with that sign-in method. Nobody from Checkstack or your administrators will ever ask for it.

### This wasn't me

Every code message has a **This wasn't me** link. It opens a page where you sign in with the method you already use and click **Block this sign-in**. The request is denied, any code that was sent stops working, and the report (`link-request-reported-not-me`) appears in the identity audit log for your administrators. The page only shows requests for the account you are signed in as.

The browser that started the blocked sign-in stops waiting within a few seconds: its waiting page switches to "This request was declined" and offers **Try again**, which starts over from the sign-in page. The same happens when an administrator denies the request while that page is open.

## Approve or deny link requests

Administrators with the right to manage users review requests under **Settings > Organization > Teams and access > Link requests** (`/settings/access/link-requests`).

Each request shows the external sign-in (strategy and account id), the email it asserted and the user it would sign in as.

1. Confirm with the person, outside Checkstack, that the external account is theirs. A matching email is not proof.
2. Click **Approve** to connect the identity, or **Deny** to reject it. Select several requests to decide them together.

You can only approve a request for a user whose access you hold yourself: approving signs the new identity in as that user, so a delegated user manager cannot use it to act as an administrator or as a member of a team they are not in. You must hold every access rule of the user's roles, be a member or manager of every team the user is a member of, and manage every team the user manages. Otherwise the request is skipped with outcome `forbidden`; a platform administrator decides it. The same rule applies to **Mark email verified**.

An approved identity signs straight in from then on. A denied identity cannot reopen its request until it expires (14 days). Pending requests also expire after 14 days. The **Identity audit log** below the list records every approval, denial, connect, email verification and break-glass action, with who did it and when.

An AI agent can do the same with `auth.listAccountLinkRequests` and `auth.decideAccountLinkRequests`; it is told to approve only after you confirm.

## Email verification

An email address is **verified** when Checkstack knows it belongs to the user:

- It becomes verified when the user signs in through LDAP, SAML or GitHub and the provider asserts exactly the stored address.
- It is cleared when users change their own email in their profile.
- Email addresses are unique without regard to case: `Jane@Acme.com` and `jane@acme.com` are the same address. When upgrading, users that only differed in case keep the address on the oldest account; the others get `+dup-<id>` added before the `@`, lose their verified flag and are listed as `email-deduplicated` in the identity audit log, so an administrator can fix them.
- LDAP entries without a `mail` attribute get a placeholder such as `jdoe@ldap.local`, which is never verified and receives no email.

Your profile shows the state next to your email. The email notification channel reads the same flag to warn about an unverified address.

Administrators who trust their directory can mark addresses verified without waiting for the next sign-in: under **Settings > Organization > Teams and access > Users**, use the row action **Mark email verified**, or select several users and click **Mark emails verified**. Placeholders are skipped and every change is audited. The same is available to agents as `auth.markEmailVerified`.

## Avoid locking everyone out

Turning off a sign-in strategy (for example password login after you set up SSO) is refused unless at least one platform administrator has another enabled sign-in method connected. Connect your SSO method to your administrator account first, then disable password login.

## Break-glass CLI

If nobody can sign in anymore, run the break-glass command where the backend runs. It talks to the database directly (`DATABASE_URL`) and records each action in the identity audit log as actor `cli`.

```bash
# Turn password login back on (running instances apply it within a minute)
bun run auth:break-glass enable-password-login

# List pending link requests and approve one
bun run auth:break-glass list-link-requests
bun run auth:break-glass approve-link <requestId>
```

In the container image:

```bash
docker exec -it <container> bun run auth:break-glass enable-password-login
```

Then sign in with an administrator's email and password, connect your SSO method under Settings > Profile > Sign-in methods, and fix the strategy configuration.
