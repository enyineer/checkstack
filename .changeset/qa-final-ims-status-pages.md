---
"@checkstack/status-page-frontend": minor
"@checkstack/status-page-backend": minor
"@checkstack/incident-frontend": minor
"@checkstack/maintenance-frontend": minor
---

Status page builder blocks collapse to a one-line summary (blocks with problems and newly added blocks stay open) and phones get an Edit / Preview switch. Public incident and maintenance detail pages keep the status page's logo, name and brand color, use the same badges as the page's blocks (severity colored, lifecycle a neutral word) and write a maintenance window on one line ("Dec 21, 2026, 5:37 PM - 6:37 PM UTC"). The incident editor no longer says "Untitled" before a title is typed. The page-wide public system label merge is now a tested pure function.
