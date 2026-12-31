---
"@checkstack/signal-backend": patch
"@checkstack/signal-common": patch
"@checkstack/signal-frontend": patch
"@checkstack/dashboard-frontend": patch
---

Visitors who are not signed in no longer receive names, ids or results over the live connection. They are only told that something changed, and their page then loads what they may see. The dashboard section "Recent activity" is shown to signed-in people only.
