---
"@checkstack/auth-backend": minor
"@checkstack/auth-common": minor
"@checkstack/auth-frontend": patch
---

Deleting a user or resetting a password ends every access at once.

- A user can be deleted whatever they created. API applications they created keep working and move to the administrator who deleted the user; replace the secret of any application whose key that person may still know.
- Deleting a user, signing out and resetting or changing a password take effect at once on every pod.
- A password reset also revokes personal access tokens and disconnects AI tools.
- People who sign in only through a provider such as LDAP, SAML or GitHub can no longer add a password with **Forgot password**, because it would outlive their account at the provider. Administrators can allow it with **Allow password for provider users** under **Settings > Organization > Sign-in > Registration**. Each password added this way is in the identity audit log.
- A reset message that cannot be delivered no longer disturbs the backend; the error is logged.
