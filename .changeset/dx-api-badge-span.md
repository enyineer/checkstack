---
"@checkstack/ui": major
"@checkstack/automation-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/voice-frontend": patch
---

`Badge` renders a `span`, so it is valid inside a paragraph or a heading. It looks the same as before.

BREAKING CHANGES:

- `Badge` no longer takes `as`. Remove the prop; it always renders a `span`.
