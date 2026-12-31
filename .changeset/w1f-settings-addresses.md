---
"@checkstack/common": major
"@checkstack/secrets-common": major
"@checkstack/integration-common": major
"@checkstack/updates-common": major
"@checkstack/usage-reporting-common": major
"@checkstack/about-common": major
"@checkstack/backstage-common": major
"@checkstack/about-frontend": patch
"@checkstack/updates-frontend": patch
"@checkstack/usage-reporting-frontend": patch
"@checkstack/settings-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/integration-frontend": patch
"@checkstack/backstage-frontend": patch
"@checkstack/command-backend": patch
"@checkstack/notification-common": patch
"@checkstack/automation-common": patch
"@checkstack/healthcheck-common": patch
"@checkstack/problems-common": patch
---

Settings links open what they name. A secret has the address `/settings/secrets/secret/<name>` and an integration provider `/settings/integrations/provider/<id>`, so a secret called "storage" and the Storage section no longer hide each other. "About this installation" has the tabs About, Updates and Usage reports, and Backstage is one page with the tabs Setup and Links. Every old address redirects, with its query and hash, so links in sent notifications and bookmarks keep working. Nothing has to be done after the upgrade.

Pages with the same name got different ones: "Notification settings", "Automation settings", "Health check settings" and "Problem settings" are the settings pages.

BREAKING CHANGES:

- The route parameters of the secret and provider pages keep their names, but the paths changed. Build links with `resolveRoute`.
- The Updates and Usage reporting settings pages are sections of `aboutSettingsPage`. The two Backstage settings pages are one, with the sections `setup` and `links`.
- A settings page whose own route would hide one of its sections is refused by `bun run check:ia`, which names the route and the section.
