---
"@checkstack/triage-frontend": patch
"@checkstack/problems-frontend": patch
---

A guest's Home no longer shows "Open problems: No open problems". Problems are signed-in only, so the guest's read was refused and the empty list read as a false all-clear; the list now shows only to callers who may read problems. A problems list whose read fails now says "Problems could not be loaded." instead of its empty state.
