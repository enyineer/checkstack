---
title: Connect sign-in methods
description: Add GitHub, SSO or LDAP to your account, approve link requests, verify email addresses and recover from a sign-in lockout.
---

Checkstack never connects a sign-in to an existing account because the email address matches. Whoever controls a directory or identity provider entry with your email would otherwise become you. Instead you connect each sign-in method yourself while signed in, an administrator approves the cases where a new sign-in matches an existing email, and a break-glass command re-opens password login if every administrator is locked out.

## Connect a sign-in method

1. Sign in with the method you already use.
2. Open your profile: click your avatar at the right of the top bar, then **Profile**, and find **Sign-in methods** (`/settings/profile/sign-in-methods`).
3. Next to the method you want to add (GitHub, SAML, LDAP, ...), click **Connect**.
4. Complete the sign-in at the provider. For LDAP, enter your directory username and password in the form that opens.

You return to the same section and the method is listed as connected. From then on either method signs you in to the same account. A connect request is valid for 10 minutes and works once, and only in the browser session that started it.

> [!NOTE]
> If the external account is already connected to a different Checkstack user, the connect is refused. Ask an administrator to remove it from that user first.

## What happens when an email matches

When someone signs in with an external identity that is not connected to anyone yet and its email belongs to an existing user, Checkstack does not sign them in. It creates a **link request** and shows "Waiting for approval" with a pointer to the Connect flow above. Nothing is linked and no session is created.

Two cases link without approval:

- **Connect.** The user started it while signed in (see above).
- **Invited users.** An administrator created the user and they never signed in. Their first sign-in through any method connects that method. After the first sign-in the account is no longer "invited".

## Approve or deny link requests

Administrators with the right to manage users review requests under **Settings > Organization > Teams and access > Link requests** (`/settings/access/link-requests`).

Each request shows the external sign-in (strategy and account id), the email it asserted and the user it would sign in as.

1. Confirm with the person, outside Checkstack, that the external account is theirs. A matching email is not proof.
2. Click **Approve** to connect the identity, or **Deny** to reject it. Select several requests to decide them together.

An approved identity signs straight in from then on. A denied identity cannot reopen its request until it expires (14 days). Pending requests also expire after 14 days. The **Identity audit log** below the list records every approval, denial, connect, email verification and break-glass action, with who did it and when.

An AI agent can do the same with `auth.listAccountLinkRequests` and `auth.decideAccountLinkRequests`; it is told to approve only after you confirm.

## Email verification

An email address is **verified** when Checkstack knows it belongs to the user:

- It becomes verified when the user signs in through LDAP, SAML or GitHub and the provider asserts exactly the stored address.
- It is cleared when users change their own email in their profile.
- LDAP entries without a `mail` attribute get a placeholder such as `jdoe@ldap.local`, which is never verified and receives no email.

Your profile shows the state next to your email. The email notification channel reads the same flag to warn about an unverified address.

Administrators who trust their directory can mark addresses verified without waiting for the next sign-in: under **Settings > Organization > Teams and access > Users**, use the row action **Mark email verified**, or select several users and click **Mark emails verified**. Placeholders are skipped and every change is audited. The same is available to agents as `auth.markEmailVerified`.

## Avoid locking everyone out

Turning off a sign-in strategy (for example password login after you set up SSO) is refused unless at least one platform administrator has another enabled sign-in method connected. Connect your SSO method to your administrator account first, then disable password login.

## Break-glass CLI

If nobody can sign in any more, run the break-glass command where the backend runs. It talks to the database directly (`DATABASE_URL`) and records each action in the identity audit log as actor `cli`.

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
