---
"@checkstack/ui": patch
"@checkstack/catalog-frontend": patch
"@checkstack/triage-frontend": patch
---

Fix wide gaps in mono text ("Down for 6  s", "04:21  PM") with a new `tightenSpaces` helper, drop the empty line under the wall-link Name field (the error is now out of flow), and add a `TopAnchored` Dialog story.
