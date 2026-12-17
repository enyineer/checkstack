---
"@checkstack/ui": minor
"@checkstack/frontend": patch
"@checkstack/triage-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/problems-frontend": patch
"@checkstack/tips-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/dashboard-frontend": patch
"@checkstack/announcement-frontend": patch
---

Every Home section now looks like it belongs to the same page. `@checkstack/ui` gains the shared section frame, `SectionCard`, with one header (icon, title, badge, one-line meta and ONE right-aligned action), one list row (`SectionCardRow`), sub-headings, one-line empty and error messages, a skeleton with the exact row height, a footer action row and `SectionCardIconButton` for compact controls. `CollapsedSectionRow` takes the same footprint, and `TerminalFeed` gets a `bare` variant for use inside a frame.

Verdict bar, Needs attention, For you, Platform problems, Reliability, Coverage gaps, Changed, Get started, the welcome tour, announcements, Your dashboards, System health and Recent activity all render through it, with one vertical rhythm between them and one footer row ("Add another dashboard", "Customize home"). "All clear" is now a calm one-line state of System health instead of a hero card; the Recent activity terminal keeps its monospace log inside the standard frame. Unpin on a pinned dashboard is now a compact icon button labelled "Unpin <dashboard>". `ProblemsList` accepts `embedded` to render as the body of a section.
