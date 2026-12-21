---
"@checkstack/pluginmanager-common": minor
"@checkstack/pluginmanager-frontend": minor
"@checkstack/about-frontend": minor
"@checkstack/secrets-frontend": minor
"@checkstack/secrets-backend-local": patch
"@checkstack/secrets-backend-vault": patch
"@checkstack/outbound-proxy-common": minor
"@checkstack/outbound-proxy-backend": minor
"@checkstack/outbound-proxy-frontend": minor
"@checkstack/auth-common": minor
"@checkstack/auth-frontend": minor
"@checkstack/auth-credential-backend": patch
"@checkstack/auth-ldap-backend": patch
"@checkstack/auth-saml-backend": patch
"@checkstack/gitops-common": minor
"@checkstack/gitops-backend": minor
"@checkstack/gitops-frontend": minor
"@checkstack/theme-frontend": patch
"@checkstack/settings-frontend": patch
"@checkstack/command-frontend": minor
"@checkstack/tips-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/satellite-frontend": patch
"@checkstack/api-docs-frontend": patch
"@checkstack/queue-frontend": patch
"@checkstack/cache-frontend": patch
"@checkstack/queue-memory-backend": patch
"@checkstack/cache-memory-backend": patch
"@checkstack/usage-reporting-backend": patch
"@checkstack/screenshots": patch
---

Admin screens say what things are, not how they are stored.

- The Plugins and About pages list features by their readable title, with package names and versions behind a disclosure. A new test fails if a package name or "monorepo" shows outside it.
- Secret detail validates the name before any request and shows "not found" for an invalid one. Secrets, backend setup and the phone layout use plain words.
- The offline bundle dedupes artifacts, shows the owning feature, a readable size and a title for every row.
- MCP settings, sessions, users, roles, teams, applications and sign-in copy are plain language. The sessions list is capped, people cannot be given the Applications role, and AI agent setup explains itself when MCP is off.
- GitOps provenance shows entity titles and kinds (new nullable `entityTitle` column, backfilled on the next sync) and plain deletion-policy labels.
- The command palette uses each page's own icon, hides repeated context and hides keyboard hints on touch screens.
- Password fields get a show/hide toggle. Appearance motion and settings section links behave consistently.
