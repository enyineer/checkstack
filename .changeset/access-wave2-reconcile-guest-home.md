---
"@checkstack/dashboard-frontend": patch
"@checkstack/frontend": patch
---

Guest Home: the "Sign in to see your systems" card is hidden for anonymous visitors whose role holds "View issues", because they get the triage Home view instead. Guests without it keep the card. Adds unit tests for the selection logic.
