---
"@checkstack/backend": patch
"@checkstack/backend-api": minor
"@checkstack/status-page-backend": patch
"@checkstack/triage-backend": patch
---

Pages, static files and well-known documents send security headers and refuse to be framed by other sites.

Public status pages, custom domains and wall links can still be embedded. A plugin can allow framing for its own public pages with `publicPathExtensionPoint.allowFraming`.
