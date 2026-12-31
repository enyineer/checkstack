---
"@checkstack/automation-backend": patch
---

An automation that cannot run as written now opens its problem for a long reason too. The reason text was cut at 300 characters but the problem story accepts 200, so the report was refused and the scan left it unseen (found by booting a real server).
