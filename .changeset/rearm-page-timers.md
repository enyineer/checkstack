---
"@checkstack/oncall-backend": patch
---

After a restart or an upgrade, the timers of open pages are armed again from the database at start-up. A timer that the restart took with it, which the in-memory queue always does, now escalates when it is due instead of up to 90 seconds later.

The same applies to alerts that are still to be raised or closed in another tool (hand-off).
