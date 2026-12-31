---
"@checkstack/status-page-common": minor
"@checkstack/status-page-backend": minor
"@checkstack/status-page-frontend": minor
"@checkstack/dashboards-common": minor
"@checkstack/dashboards-backend": minor
"@checkstack/dashboards-frontend": minor
"@checkstack/announcement-common": minor
"@checkstack/announcement-backend": minor
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
"@checkstack/navigation-common": minor
"@checkstack/navigation-backend": minor
---

Register capabilities for status pages, dashboards, announcements,
notifications and navigation. Publishing a status page, custom domains and
subscribers move to a new global `statuspage.publication.manage` rule.
Dashboards list/get/home accept team-grant-only users, the organization home
needs the new `dashboards.home.manage`, and personal home choices need only
sign-in. New `dashboards.getPublicAccessGaps` and a public-dashboard warning in
the editor and propose dry run. `notification.notification.send.manage` becomes
`notification.notification.operate`.
