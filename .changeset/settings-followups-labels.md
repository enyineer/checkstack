---
"@checkstack/pluginmanager-frontend": minor
"@checkstack/integration-frontend": minor
"@checkstack/satellite-frontend": minor
"@checkstack/announcement-frontend": minor
"@checkstack/queue-frontend": minor
"@checkstack/cache-frontend": minor
"@checkstack/auth-frontend": minor
"@checkstack/gitops-frontend": patch
---

Settings pages follow the Porcelain pattern and sentence case. Plugin events and the provider connections page sit in a settings section with their own description; the connections page drops its back link (the breadcrumb names the provider) and has a single primary action. Labels and dialog titles are now sentence case ("New announcement", "Create satellite", "Save configuration", "Webex connections", "Cache usage", "Orphaned entities", the auth settings tabs and dialogs). Code that matches on the old text must change: e2e specs and the user guide were updated.

Upgrade notes (not a breaking change to any package API):
- Display text only: labels, dialog titles and tab names are sentence case now ("New announcement", "Create satellite", "Save configuration", "Webex connections", "Cache usage", "Orphaned entities", the auth settings tabs and dialogs). Anything that matches on the old text (e2e specs, scripted UI tests) must use the new text; ids, routes and stored values are unchanged.
