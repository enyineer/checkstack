---
"@checkstack/common": minor
"@checkstack/ui": minor
"@checkstack/automation-common": patch
"@checkstack/satellite-frontend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/backend": patch
"@checkstack/dev-server": patch
"@checkstack/frontend": patch
"@checkstack/healthcheck-browser-frontend": patch
"@checkstack/healthcheck-container-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/auth-github-backend": patch
"@checkstack/auth-ldap-backend": patch
"@checkstack/auth-saml-backend": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/integration-teams-backend": patch
"@checkstack/integration-webex-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/automation-frontend": patch
"@checkstack/scripts": patch
---

Every link from the app to the docs is built by one helper, and a guard checks that its page and heading exist. The links behave the same for operators: the docs are served by every instance at `/checkstack/`, on the operator's own domain, and the "Which image do I need?" and "Learn more" links of the satellite dialog, the custom-domain link of the status page builder and the field-help "Learn more" links now open that same-origin copy (the docs of the running version) instead of the public site. Nothing needs to be done when upgrading.

Plugin authors: `docsPath({ slug, anchor? })` takes an object and a slug from `APP_DOC_SLUGS` (it took the slug as a plain argument); `docsUrl({ slug, anchor? })` is the absolute address on the public docs site, for text read outside the app (also available as `@checkstack/common/docs-links`). A field help `docsPath` (`x-help`) now holds the value of `docsPath(...)` (a same-origin `/checkstack/...` path) instead of a path below the docs root, and the field-help link no longer opens the public site. `bun run check:docs-links` fails when a docs link is written by hand or points at a page or heading that does not exist.
