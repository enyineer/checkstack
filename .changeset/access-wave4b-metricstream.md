---
"@checkstack/metricstream-backend": minor
"@checkstack/metricstream-frontend": patch
---

Streams follow a team role on the systems they are linked to (configuration edge). Any role on a linked system reads the stream, changing it needs the Editor role on every linked system, and a stream linked only to private systems is hidden from callers without a team role. `setSystemLinks` requires manage on each system a caller without the global stream manage rule adds. Links are cleaned when a system is deleted. The linked-systems picker offers only systems the caller can change.
