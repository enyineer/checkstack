---
title: "Sign-in methods"
description: "Configure built-in credentials, GitHub OAuth, SAML 2.0 SSO, LDAP/Active Directory, and group-to-role mapping for Checkstack."
---

Checkstack provides flexible authentication options for both small teams and enterprise environments. This page is the operator reference for configuring the built-in strategies and mapping directory groups to Checkstack roles.

For machine-to-machine access (CI pipelines, scripts), see [API keys](/checkstack/user-guide/reference/api-keys/) and the [public REST API](/checkstack/user-guide/reference/public-rest-api/). To build your own auth strategy as a plugin, see [Custom auth plugins](/checkstack/developer-guide/security/custom-auth-plugins/).

## Built-in authentication

### Email and password

Standard email/password authentication with:

- Secure password hashing (bcrypt)
- Password reset via email
- Account lockout protection

#### Brute-force protection

Sensitive endpoints (sign-in, password reset) are rate-limited per client IP. The
limiter is enabled automatically in production (`NODE_ENV=production`) and is
disabled in local development so it does not get in your way.

The rate-limit counter is stored in a shared database table
(`better_auth_rate_limit`), not in each pod's memory. This matters when you run
Checkstack as multiple replicas behind one database: an in-memory per-pod counter
would let N replicas each allow the full limit, multiplying the effective cap by
N. Backing the counter with the shared database keeps a single global limit across
all replicas. No configuration is required.

Expired counter entries are pruned automatically: an hourly background job deletes
rows whose window has long elapsed, so the shared table does not grow unbounded.

The limiter keys on the client IP. Behind a reverse proxy, read
[Client IP behind reverse proxies](#client-ip-behind-reverse-proxies) so a client
cannot pick its own IP through a forged `X-Forwarded-For` header.

#### Per-account sign-in throttle

Email and password sign-in (`POST /api/auth/sign-in/email`) is also throttled per
email address, independent of the client IP. Rotating or forging source addresses
therefore does not buy an attacker more password guesses against one account.

- Failed sign-ins (wrong email or password) are counted per normalized email
  (trimmed, case-insensitive) in a shared database table, so the cap holds
  across all replicas.
- After 30 failed attempts within 15 minutes, further sign-ins for that email are
  refused with `429 Too Many Requests` until the window ends. The refusal is the
  same whether or not the email has an account, so it cannot be used to discover
  accounts.
- Successful sign-ins are never counted, so normal use never hits the limit. A
  user who mistypes a password a few times is not affected.
- The throttle is always on (including local development) and needs no
  configuration. Its counters are pruned by the same hourly job as the LDAP
  login throttle.

```bash
# After 30 wrong passwords for one email within 15 minutes:
curl -i -X POST https://checkstack.example.com/api/auth/sign-in/email \
  -H 'Content-Type: application/json' \
  -d '{"email":"alice@example.com","password":"wrong"}'
# HTTP/1.1 429 Too Many Requests
```

> [!NOTE]
> Because the counter is per account, someone who knows a user's email can
> temporarily block that user's password sign-in by failing repeatedly. The block
> lifts on its own when the 15-minute window ends, and SSO strategies (SAML,
> GitHub) are unaffected.

#### Password reset and registration

- A successful password reset ends every other access to the account: browser
  sessions, personal access tokens and connected AI tools.
- **Forgot password** always gives the same answer. Somebody who signs in only
  through a provider (LDAP, SAML, GitHub) gets no message, because a password
  would keep working after the provider removes them. To allow it, turn on
  **Allow password for provider users** under
  **Settings > Organization > Sign-in > Registration**. Each password added this
  way is recorded in the identity audit log.
- Changing your email address in your profile marks the new address as
  unverified. It becomes verified again when you sign in through a company
  identity provider (LDAP, SAML, GitHub) that asserts exactly that address, or
  when an administrator marks it verified. See
  [Connect sign-in methods](/checkstack/user-guide/guides/connect-sign-in-methods/#email-verification).
- Until the onboarding has created the first administrator, public sign-up is
  refused, so nobody can claim a fresh instance before you finish the setup.
- Public sign-up is on by default. While it is on, somebody who tries to sign up
  with an address can tell whether it already has an account: a new account is
  signed in at once, an existing one is refused. Turn off registration
  (**Settings > Organization > Sign-in > Registration**,
  `/settings/sign-in/registration`) to give every address the same answer.

### Who may create an account

In a new installation only administrators create accounts, under **Settings > Organization > Teams and access > Users**. To let people create one themselves, turn on **Allow registration** under **Settings > Organization > Sign-in > Registration** (`/settings/sign-in/registration`). Everybody who can open Checkstack can then sign up and gets the Viewer role.

The setting also decides about the first sign-in through a method such as GitHub, LDAP or SAML. While it is off, somebody without an account is refused there too. Turn it on when your directory should create the accounts.

An installation from before 1.0 keeps the choice it had. If you never changed it, registration stays on.

### Turning sign-in methods on and off

The **Status** switch on a sign-in method's setup page (open it from **Settings > Organization > Sign-in > Sign-in methods**, `/settings/sign-in/strategy/<id>`) is enforced
by every strategy: a disabled LDAP or SAML strategy refuses to log anyone in,
including IdP-initiated SAML responses. Changes to strategies, the registration
toggle, and the MCP / OAuth settings take effect as soon as you save them
(there is no separate reload step) and apply to every replica of a multi-pod
deployment: the replica that saved the change notifies the others, and each
replica also re-checks the settings every minute as a safety net.

Disabling a strategy is refused when no administrator could sign in
afterwards: at least one platform administrator must have another enabled
sign-in method connected. If you lock yourself out anyway, re-enable password
login with the [break-glass CLI](/checkstack/user-guide/guides/connect-sign-in-methods/#break-glass-cli).

### Setting up a sign-in method

**Settings > Organization > Sign-in > Sign-in methods** lists every method as a row: its status (**On**, **Off** or **Not set up**), how many accounts signed in with it, and a **Set up** or **Edit** link. Each method has its own setup page with these sections, top to bottom:

| Section | What it holds |
|---------|---------------|
| **Before you start** | The method's setup steps and the URLs to register at the identity provider (the OAuth callback URL, the SAML ACS and metadata URLs), each with a copy button. |
| The method's settings | The fields, in sections (for example Connection, Service account and User lookup for LDAP). |
| **Test** | Checks the settings on the page without saving them (see below). Absent for email and password. |
| **Status** | The switch that turns the method on. While it is off, people who use it cannot sign in. |

The sign-in test checks what it can without a real sign-in:

| Method | What the test does |
|--------|--------------------|
| LDAP | Connects, binds with the service account, runs the user search once and reports how many entries matched. It never shows entry data. |
| SAML | Fetches the IdP metadata URL (or parses the pasted metadata, or checks the manual URL and certificate) and reports the IdP entity ID and when its signing certificate expires. An expired certificate fails. |
| GitHub | Checks the client ID and secret format only. GitHub cannot confirm the values without a real sign-in, and the result says so. |

A secret you leave blank in the test uses the stored one, exactly as a save does.

### GitHub OAuth

Single sign-on using GitHub accounts. Users authenticate through GitHub and are automatically created in Checkstack on first login.

## Enterprise SSO

### SAML 2.0

Checkstack supports SAML 2.0 Service Provider (SP) initiated SSO, enabling integration with enterprise identity providers:

- **Okta**
- **Azure Active Directory**
- **OneLogin**
- **Google Workspace**
- **Any SAML 2.0 compliant IdP**

#### Configuration

Navigate to **Settings > Organization > Sign-in > Sign-in methods** (`/settings/sign-in/strategies`), open the SAML SSO row and configure it on its setup page:

| Field | Description |
|-------|-------------|
| `IdP Metadata URL` | URL to your IdP's SAML metadata (recommended) |
| `IdP SSO URL` | Single Sign-On URL (if not using metadata) |
| `IdP Certificate` | X.509 certificate for signature validation |
| `SP Entity ID` | Unique identifier for Checkstack (default: `checkstack`) |
| `Attribute Mapping` | Map SAML claims to user fields (email, name) |

#### Replay protection and metadata caching

Every accepted SAML assertion is recorded in a shared database table until its
`NotOnOrAfter` time. Presenting the same assertion again, on any replica, is
rejected with "This SAML response has already been used". `InResponseTo` is not
enforced, so IdP-initiated SSO keeps working.

When you configure an `IdP Metadata URL`, Checkstack fetches the metadata with a
10 second timeout and caches it for one hour in the platform cache. After you
rotate the IdP signing certificate, the new metadata is picked up within the
hour; paste the metadata XML directly if you need the change to apply at once.

### LDAP/Active Directory

Checkstack supports LDAP and Active Directory authentication:

| Field | Description |
|-------|-------------|
| `Server URL` | LDAP server URL (e.g., `ldaps://ldap.example.com:636`) |
| `Bind DN` | Service account for searching users |
| `Bind Password` | Service account password |
| `Base DN` | Search base (e.g., `ou=users,dc=example,dc=com`) |
| `Search Filter` | User search filter (e.g., `(uid={0})` or `(sAMAccountName={0})`). It must match one entry; several matches are refused |
| `Username attribute` | Identifies a returning person, in any letter case (e.g., `uid` or `sAMAccountName`) |

#### Protection of LDAP sign-in

- The username is escaped (RFC 4515) before it is placed into the search
  filter, so characters like `*`, `(` and `)` can never change the filter.
  Every `{0}` in the filter is replaced.
- "Unknown user" and "wrong password" return the same message, so the login
  form cannot be used to discover which usernames exist.
- Failed logins are counted per username in a shared database table. After 30
  failed attempts within 15 minutes, further attempts for that username are
  refused until the window ends. Successful logins are never counted, so normal
  use never hits the limit. Attempts sent at the same moment count together.

## How a sign-in finds its account

Checkstack never links a sign-in to an existing user because the email
matches. Whoever controls an identity provider or directory entry with
someone's email address would otherwise become that person, including an
administrator. When an LDAP, SAML or GitHub sign-in arrives, Checkstack
resolves the user in this order:

1. The exact external identity (strategy plus account id, such as the LDAP
   username, the SAML NameID or the GitHub user id) is already connected to a
   user: that user signs in.
2. The user started a **Connect** from Settings > Profile > Sign-in methods:
   the identity is connected to them.
3. An administrator created the user and they never signed in: the identity is
   connected on that first sign-in.
4. Another user has the same email address: the sign-in becomes a **link
   request** that an administrator approves or denies. Nothing is linked and no
   session is created until then.
5. No user has the email: a new user is created (subject to the registration
   settings).

See [Connect sign-in methods](/checkstack/user-guide/guides/connect-sign-in-methods/) for the user and administrator flows.

## Group-to-role mapping

Both SAML and LDAP strategies support automatic role assignment based on directory group memberships.

### How it works

1. **Group extraction**: When a user authenticates, Checkstack extracts their group memberships from the directory response
2. **Mapping lookup**: Groups are matched against configured mappings
3. **Role assignment**: Matched Checkstack roles are assigned to the user

### Configuration

Enable group mapping in the strategy configuration:

```text
Group Mapping:
  - Enabled: true
  - Group Attribute: memberOf (LDAP) or http://schemas.xmlsoap.org/claims/Group (SAML)
  - Mappings:
    - Directory Group: CN=Developers,OU=Groups,DC=example,DC=com
      Checkstack Role: developers
    - Directory Group: CN=Admins,OU=Groups,DC=example,DC=com
      Checkstack Role: admin
  - Default Role: users (optional, assigned to all users from this directory)
```

### Managed role sync

Checkstack uses a **managed role sync** pattern that distinguishes between directory-controlled roles and manually-assigned roles:

**Managed roles** (roles configured in mappings):

- Added when user gains group membership in directory
- Removed when user loses group membership in directory
- Fully synchronized on every login

**Unmanaged roles** (roles not in any mapping):

- Preserved during sync
- Can be manually assigned/removed by Checkstack administrators
- Not affected by directory changes

**Example scenario:**

1. User belongs to "Developers" group in AD -> assigned `developers` role
2. User is also manually assigned `reporting-viewer` role in Checkstack
3. User is removed from "Developers" group in AD
4. On next login: `developers` role is removed, `reporting-viewer` role is preserved

### Invalid role handling

If a mapping contains a role ID that no longer exists in Checkstack:

- The invalid role is silently skipped
- Other valid roles are still assigned
- Authentication succeeds (never fails due to mapping issues)

## Client IP behind reverse proxies

IP-based rate limits need the address of the person, not of your proxy. Without
a proxy, Checkstack uses the address the connection comes from. Behind reverse
proxies, set `CHECKSTACK_TRUSTED_PROXY_HOPS` to how many there are:

```env
# One reverse proxy (e.g. nginx or a cloud load balancer) in front of Checkstack
CHECKSTACK_TRUSTED_PROXY_HOPS=1
```

With `N` trusted hops, Checkstack uses the `N`-th `X-Forwarded-For` entry counted
from the right (the address your outermost trusted proxy saw) for the sign-in
rate limiter, the dynamic client registration limiter, the limit on telemetry
requests with a wrong token or webhook secret, and the IP recorded on sessions. While it is unset, Checkstack uses the first `X-Forwarded-For` entry,
which the client writes itself, and logs a warning at startup in production. Set
it too high and clients can again pick their IP; set it too low and all clients
share the IP of one of your proxies.

## API tokens (External applications)

For machine-to-machine access, create **External applications** in **Settings > Organization > Teams and access > Applications** (`/settings/access/applications`):

- Each application receives an API key (`ck_<appId>_<secret>`)
- Assign roles to control what the application can access
- Optionally assign to teams for resource-level access

Delegated administrators (users without the full `*` admin grant) can only hand
out authority they hold themselves: they can only assign roles, add access
rules to roles, and edit or regenerate the secret of applications whose access
rules they already hold, and they cannot remove the admin role from an
administrator. They can switch sign-in methods on and off, but only a full
administrator can change the settings of an external method (LDAP, SAML, GitHub
or another provider), because those settings decide who gets in and with which
roles.

See [API keys](/checkstack/user-guide/reference/api-keys/) for the full operator walkthrough and [Public REST API](/checkstack/user-guide/reference/public-rest-api/) for the wire format.

## See also

- [Custom auth plugins](/checkstack/developer-guide/security/custom-auth-plugins/) - building your own authentication strategy as a plugin.
