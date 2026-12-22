---
"@checkstack/command-backend": patch
---

Every page load asks the auth service fewer questions. The command palette looked up team grants for every command, also for those the caller's own rules already open and for callers who are in no team. That was up to 38 internal requests per page load; for administrators and people without a team it is now none.
