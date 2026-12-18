---
"@checkstack/oncall-backend": minor
"@checkstack/oncall-common": minor
"@checkstack/oncall-frontend": patch
"@checkstack/voice-backend": minor
"@checkstack/oncall-goalert-backend": patch
---

Close the remaining on-call and voice open items.

- Policy warnings are judged per attached system: a person with a team Responder grant is only exempt from the "cannot operate pages" warning when the grant covers a system the policy is attached to (a system attachment, the member systems of a group attachment, the systems a team attachment's team owns or edits). A Responder grant on an unrelated system no longer silences it. A policy attached to nothing yet falls back to a grant on any system. `previewPolicyWarnings` takes an optional `policyId` (additive) and the policy editor passes it.
- The container CPU limit follows `/proc/self/cgroup` (cgroup v2 `0::/path`, cgroup v1 `cpu` / `cpu,cpuacct`) and walks up the parents, using the tightest quota; it falls back to the cgroup root.
- Speech pod reports: every heartbeat deletes reports older than the TTL, and a pod removes its own report on graceful shutdown (platform shutdown hook).
- GoAlert protocol IT covers a schedule with an override (replace and add) next to the existing multi-rotation and time-restricted rule coverage.

State and scale: speech pod reports stay in the shared platform config table; nothing new is pod-local. No breaking changes.
