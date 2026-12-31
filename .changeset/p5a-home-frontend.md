---
"@checkstack/triage-frontend": minor
"@checkstack/frontend-api": minor
"@checkstack/frontend": minor
"@checkstack/dashboards-frontend": minor
"@checkstack/healthcheck-frontend": minor
---

Home (`/`) is now the triage queue: current problems grouped by system, worst first, with a Starred / My teams / All scope switch (kept in `?scope=` and per browser), the top bar's environment, folded counts ("3 checks · 18 alerts", "downstream of X"), maintenance-demoted issues dimmed, Open incident / Open system, Acknowledge (only for users who can manage the system, gated from the contract), a personal Snooze (1 h, 4 h, 24 h, until tomorrow 9:00), "Your tasks", a healthy-systems footer and a calm "All systems healthy" empty state. It updates live on `TRIAGE_ISSUES_CHANGED`.

- New `@checkstack/triage-frontend`: the Home triage view, the Home sidebar badge (unacknowledged systems via `triage.getIssueCount`) and the live favicon source (`getIssueCount().worstStatus`).
- `@checkstack/frontend-api`: new `HomeViewSlot` (metadata `{ id, title, order? }`, context `{ viewSwitch }`). The shell renders one view, chosen by `?view=<id>`, the user's last choice (per browser) or the lowest order, and hands it a "Triage | Dashboard" switch.
- `@checkstack/dashboards-frontend`: the configurable home dashboard is now Home's `dashboard` view (`/?view=dashboard`).
- `@checkstack/healthcheck-frontend`: removed the health-only favicon source; triage reports the favicon status across every issue source in one read.

Upgrade notes (not a breaking change to any package API):
- `HomePageSlot` is deprecated in favour of `HomeViewSlot`. A remaining filler still renders, as an extra Home view titled "Home page" listed after every `HomeViewSlot` view; it is removed in a later minor.
- `/` no longer opens the home dashboard by default; use `/?view=dashboard` (or the view switch, which is remembered).
