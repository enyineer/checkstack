---
"@checkstack/ui": minor
"@checkstack/catalog-frontend": patch
"@checkstack/triage-frontend": patch
"@checkstack/ai-backend": patch
---

Add `TightText` to `@checkstack/ui`: renders a short value ("9 s", "04:21 PM") with a narrow gap also in a monospace face, where a thin space alone still rendered as a wide gap. The system page's "Down for" value and the wall clock use it. The Home tasks strip no longer shows a grey block in an unfilled last-row slot. The docs index reflects the new theming note.
