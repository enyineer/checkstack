---
title: "Configure LDAP"
description: "Connect Checkstack to an LDAP directory or Active Directory, map groups to roles, and enable LDAP-backed sign in for your users."
---

This walkthrough configures the LDAP authentication strategy against an external directory and maps `memberOf` groups to Checkstack roles so users land with the right access on first login. Active Directory and OpenLDAP are both supported; the worked example covers Active Directory, with notes for OpenLDAP where the syntax differs.

For the full strategy reference, see [Authentication strategies](/checkstack/user-guide/reference/authentication-strategies/).

## 1. Install the LDAP plugin

If the LDAP strategy is not already installed on your instance, follow [Install a plugin](/checkstack/user-guide/guides/install-a-plugin/) to add `@checkstack/auth-ldap-backend` from npm.

Once installed, the **LDAP** strategy appears in the authentication settings.

## 2. Prepare a service account on the directory

The strategy needs a bind DN with read access to the user and group subtrees. Do not reuse a human account.

For Active Directory, create a service user (e.g. `svc-checkstack`) in an OU you control, set a strong password, and grant it `Read` permission on the OUs that contain the users you will authenticate.

For OpenLDAP, create an entry like `cn=checkstack,ou=services,dc=example,dc=com` with read ACLs on the user and group subtrees.

> [!IMPORTANT]
> Use LDAPS (`ldaps://`) in production. The strategy supports plain LDAP for local testing, but it sends the bind password in clear text.

## 3. Open the Checkstack auth settings

Sign in to Checkstack as an administrator. Open **Settings > Organization > Sign-in > Sign-in methods** (`/settings/sign-in/strategies`). Each sign-in method is a row with its status and how many users signed in with it. Click **Set up** on the **LDAP** row to open its setup page (`/settings/sign-in/strategy/ldap`).

The page runs top to bottom: **Before you start** (setup steps), the LDAP settings in sections, **Test**, and **Status**.

## 4. Fill in the connection settings

Active Directory example:

| Field | Value |
|-------|-------|
| **Server URL** | `ldaps://ad.example.com:636` |
| **Bind DN** | `CN=svc-checkstack,OU=ServiceAccounts,DC=example,DC=com` |
| **Bind Password** | The service account password (marked secret, masked in the UI) |
| **Base DN** | `OU=Users,DC=example,DC=com` |
| **Search Filter** | `(sAMAccountName={0})` |
| **Username attribute** | `sAMAccountName` |
| **Timeout** | `5000` (milliseconds) |

OpenLDAP example:

| Field | Value |
|-------|-------|
| **Server URL** | `ldaps://ldap.example.com:636` |
| **Bind DN** | `cn=checkstack,ou=services,dc=example,dc=com` |
| **Base DN** | `ou=people,dc=example,dc=com` |
| **Search Filter** | `(uid={0})` |
| **Username attribute** | `uid` |

`{0}` in the search filter is the placeholder for the username the user types at sign in. The filter must match exactly one entry: a sign-in that matches several is refused, and the backend log names the typed name. Match only on attributes that people cannot change themselves in the directory.

The **Username attribute** is how Checkstack recognizes a returning person, without regard to letter case. Choose an attribute that is unique and that people cannot change themselves. If the filter also matches another attribute, such as `mail`, people reach the same account whichever name they type. An entry without the attribute is recognized by the typed name.

> [!NOTE]
> Changing the **Server URL** asks for the bind password again, for a test and for a save: a stored password is never sent to a server it was not entered for. Enter the current password if it is the same on the new server. A stored **Custom CA certificate** has to be entered again too.

### Attribute mapping

The defaults work for most directories:

- **Email** - `mail`
- **Name** - `displayName`
- **First name** - `givenName` (optional)
- **Last name** - `sn` (optional)

Override these if your schema uses different attribute names.

### TLS

If you front the directory with a private CA:

- **Reject unauthorized certificates** - leave `true`.
- **Custom CA certificate** - paste the CA in PEM format. This field is marked secret.

### Provisioning

- **Auto-create users** - if `true`, users are created in Checkstack on first successful sign in. Recommended. If `false`, only people who already have an account can sign in; one whose directory email matches an existing user gets a link request.
- **Auto-update users** - if `true`, attribute mappings are refreshed on every login (name, email, group memberships).

If a user with the same email already exists (for example a password account),
the first LDAP sign-in becomes a link request for an administrator. Users can
skip that by connecting LDAP themselves under Settings > Profile > Sign-in
methods. A directory entry without a `mail` attribute gets a placeholder
address (`<username>@ldap.local`) that is never treated as verified. See
[Connect sign-in methods](/checkstack/user-guide/guides/connect-sign-in-methods/).

## 5. Configure group-to-role mapping

Group mapping auto-assigns Checkstack roles based on `memberOf` attributes returned in the user record. Without it, every LDAP user lands with no roles.

In the **Group Mapping** section:

1. Toggle **Enabled** on.
2. **Group Attribute** - `memberOf` for AD and most LDAP schemas.
3. **Mappings** - add one row per directory group you want to map. For each row:
   - **Directory group** - the full DN of the group, exactly as it appears in `memberOf`. For example `CN=Checkstack Admins,OU=Groups,DC=example,DC=com`.
   - **Checkstack role** - pick a role from the dropdown.
4. **Default role** (optional) - assign a baseline role to every user authenticated through LDAP.

> [!NOTE]
> Group mapping uses **managed role sync**: roles configured in mappings are added when the user is in the group and removed when they leave. Roles assigned manually by an admin are preserved across logins. See [Authentication strategies](/checkstack/user-guide/reference/authentication-strategies/).

## 6. Test, save and enable

1. In the **Test** section, click **Run test**. Checkstack connects to the directory with the settings on the page, binds with the service account and runs the user search once. It reports how many entries matched (never their data). Nothing is saved by the test, and a bind password you left blank uses the stored one.
2. In the **Status** section, switch on **Let people sign in with LDAP**.
3. Click **Save changes**. You return to the list, where the LDAP row now reads **On**.
4. Open a private browser window and visit your Checkstack instance.
5. Sign in with an LDAP username and password.

On first login, Checkstack runs the bind, searches for the user using your filter, fetches the configured attributes, and provisions the local account.

## 7. Troubleshoot

If sign-in fails:

- **Bad credentials** - confirm the user types the same username format your filter expects. `sAMAccountName` for AD does not include the domain prefix.
- **No such object / no results** - the search filter or base DN is wrong. Test the filter with `ldapsearch` against the same bind DN.
- **Connection refused / timeout** - network or firewall problem. Confirm the Checkstack host can reach the directory on port 636 (LDAPS) or 389 (LDAP).
- **Self-signed certificate** - either install the CA into the strategy config or, for local testing only, set **Reject unauthorized certificates** to `false`.
- **Groups not mapping** - log a failed user's `memberOf` value (in debug log mode) and confirm the DN you configured in the mapping matches exactly, including case.

## See also

- [Authentication strategies](/checkstack/user-guide/reference/authentication-strategies/) - full strategy reference and managed role sync.
- [Configure SAML SSO](/checkstack/user-guide/guides/configure-saml-sso/) - the SAML 2.0 walkthrough.
- [Create your first team](/checkstack/user-guide/guides/create-a-team/) - layer resource-scoped access on top of role assignments.
