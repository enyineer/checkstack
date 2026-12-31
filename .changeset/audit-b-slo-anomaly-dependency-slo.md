---
"@checkstack/slo-backend": patch
"@checkstack/slo-frontend": patch
---

SLOs measure what they say

- A system that nothing measures (no check, only paused checks, or no result yet) is no longer treated as down. Pausing the only failing check ends the outage.
- An SLO of one health check follows only that check. Before, any failing check of the system counted.
- "Ignore outages of dependencies" now also works when the dependency fails first, and with several failing dependencies.
- "Never count these dependencies" now does what it says, also when all other downtime counts. Before, exactly the listed dependencies were counted.
- The "SLO missed" problem closes when old downtime leaves the period or when the SLO is changed so that it is met again, and it opens when a stricter target is missed at once.
- An SLO with a target of 100% is reported as missed after any downtime.
- When the health of a system cannot be read for a moment, the downtime of an ongoing outage stays recorded. An outage whose recovery was missed ends when the system really recovered.
- Many SLOs that fail at the same time cause fewer reads.

Downtime that was recorded wrongly before this version stays in the history until it leaves the period of the SLO. If an SLO shows such downtime, create it again to start with a clean history.
