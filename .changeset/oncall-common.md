---
"@checkstack/oncall-common": minor
---

New package: the contract of the on-call plugin. Access rules for two team-scopable resources (`oncall.schedule`, `oncall.policy`), the View on-call and Manage on-call capabilities, the RPC contract (`OncallApi`: schedules, layers, overrides, escalation policies, attachments, `whoIsOnCallForSystem` / `ForGroup` / `ForGroups` / `ForTeam`, `listShifts`, `myShifts`), the routes under Incidents > On-call, a welcome-tour chapter, and the PURE resolution shared by backend and frontend: layered rotations with weekly restriction windows and DST-correct handoffs, overrides, the system > group > owning-team attachment precedence and the escalation chain.
