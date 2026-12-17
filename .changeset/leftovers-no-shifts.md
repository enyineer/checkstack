---
"@checkstack/frontend": patch
"@checkstack/frontend-api": patch
"@checkstack/triage-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/tips-frontend": patch
"@checkstack/ui": patch
"@checkstack/backend": patch
"@checkstack/incident-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/status-page-frontend": patch
---

Home's lower band no longer shifts when the queue's first answer lands: the shell holds it back until the top band reports its data settled (`useReportHomeTopSettled` / `useHomeTopSettled`, error and denial count as settled, with a 3 s timeout so a section that never reports cannot hide it forever), and the pinned-dashboards skeleton now matches its most common answer. Tip banners (the late-arriving "What an incident is" card that pushed `/incidents` and `/health-checks` down on a slow connection) reserve the height they took last time on this device, or a typical banner's height on a first visit, while their answers load. Markdown with embedded HTML leaves the raw HTML nodes out until the lazy parser is ready (never as literal text), and the incident, maintenance and status-page event pages preload the parser (`preloadMarkdownHtml`). The static-asset guard now also proves the immutable header and the hard 404 by behaviour.
