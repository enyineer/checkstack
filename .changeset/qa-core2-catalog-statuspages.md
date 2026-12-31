---
"@checkstack/catalog-frontend": minor
"@checkstack/catalog-backend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/problems-frontend": patch
"@checkstack/status-page-frontend": minor
"@checkstack/status-page-common": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/embed-common": patch
"@checkstack/embed-frontend": patch
"@checkstack/backstage-frontend": patch
"@checkstack/slo-common": patch
---

QA fixes for the system hub, status pages, dashboards and embeds. The system Overview of an unmonitored system offers "Set up monitoring" steps, an empty Signals tab explains how to link a stream, and the Dependencies editor shows each system's real status next to its name. Save summaries no longer quote an "untitled" placeholder, and the preview drawer reads in plain words. Imported systems show a readable source instead of host and entity reference in Recent changes. Status pages use "address" and "blocks" everywhere, list full addresses with a copy action, and public times show their time zone. A fresh query explorer opens on a system. The embeds settings and Backstage pages use plain names ("Backstage entity tab", "LDAP distinguished name").
