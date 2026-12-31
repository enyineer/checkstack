---
"@checkstack/oncall-backend": minor
---

Paging, escalation and responders. A page (open, acknowledged, resolved, expired) opens when a problem opens on a system whose effective attachment has an escalation policy, or when someone or an automation pages the system; one active page per system and problem. Each level is sent as a critical page (`urgency: "page"`, bypassing quiet hours and digests) with an Acknowledge action and the level's call flow, then escalates on a delayed queue job, repeats the chain and expires, telling the owning team. Acknowledging (page, chat button, phone key, Home) stops it and makes the person the problem's responder; a closing problem resolves its pages. Hook-backed automation triggers (on-call changed, page opened/acknowledged/escalated/expired) and actions (page on-call, assign problem to on-call). Optional alert hand-off to external providers through a secret reference.

State and scale: pages, their timeline and the on-call baseline are Postgres rows (migrations 0002 and 0003); steps are idempotent delayed jobs that re-read the page, transitions are status-guarded updates, a minutely sweep re-arms lost timers, and the on-call-changed baseline is a compare-and-set, so every pod answers the same.

Also: attaching a schedule or policy needs read access to it, a team attachment needs management of the team, a policy may only name readable schedules and teams, who-is-on-call hides a private schedule's name, a schedule whose provider is missing answers unknown with a reason instead of failing the view, migrated schedules get the system's owning team at boot, and the page step job ids contain no colon.
