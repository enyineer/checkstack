---
"@checkstack/oncall-frontend": minor
"@checkstack/oncall-common": minor
"@checkstack/oncall-backend": minor
"@checkstack/oncall-backend-api": patch
"@checkstack/oncall-goalert-backend": patch
"@checkstack/incident-common": patch
---

On-call now speaks about alerts and steps, and tells somebody who was just woken up what matters first.

- An on-call page is an "on-call alert", an escalation level is a "step", and "Paging sync" is "Sync with other tools". The menu reads "On-call schedules", "On-call alerts", "Escalation policies" and "Sync with other tools". Routes, procedures, events and stored data keep their names, and the old words still find the pages in the search.
- "Alert the people on call" asks first, names the person, the system and who is next, and writes the reason under the button when it cannot be used.
- Everyone an alert was sent to can acknowledge it on its page, also without the right to respond to other alerts. Before, that worked only from a notification or a phone call.
- An alert says "Step 2 of 3", when the next step is alerted and who is handling it, right under its title. The problem, the incident and the escalation policy are links with their names. Open alerts come first in the list.
- The times under "If nobody answers" and in the policy editor count from the start, so they always grow. A step with nobody to alert is named as skipped.
- The list of schedules and the page of a schedule show who is on call now. The new read `whoIsOnCallForSchedules` answers for up to 200 schedules at once and says when a tool could not be reached, instead of "nobody".
- A layer without people says "Nobody yet". Handoffs and windows use the 12 or 24 hour clock of the reader, time zones are named by city, and overrides are shown in the reader's own time zone.
- The timeline shows 14 whole days up to the edge of its box and marks now.
- Long names no longer push cards off a phone, and errors no longer show raw server texts.
