---
"@checkstack/frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/triage-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/ui": patch
---

The sidebar shows a chevron on the active group too (group toggles use `useDisclosure`, so `aria-expanded` and `aria-controls` are real) and the active group can be folded for the current visit. Three settings pages no longer repeat their title in a section card (Announcements, Secrets, Wall links). A sortable dashboard table header is a real button with `aria-sort`, and the automation "Continue on error" toggle is a labelled checkbox. Every other clickable `div`/`tr`/`span` is either operable from the keyboard or carries a `clickable-ok:` justification, enforced by `bun run check:disclosure`.
