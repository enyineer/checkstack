---
"@checkstack/oncall-backend": patch
"@checkstack/oncall-common": minor
"@checkstack/oncall-frontend": patch
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
---

On-call alerts reach somebody, and end everywhere, also when something fails on the way.

- A problem that comes back after it was over, or that is still there when its mute or maintenance ends, alerts the people on call again.
- When the schedule of a step cannot be read, the next step is alerted instead. Checkstack goes back to the missing step before the alert ends, and keeps trying while nobody else is left.
- An alert whose first notification failed, and a problem whose alert could not be opened, are found again every minute. One that keeps failing does not hold up the others.
- With an on-call schedule and no escalation policy, the person on call becomes the responder of a problem also when the schedule could not be read at first.
- An acknowledge, decline or escalate that arrives while other people are still being notified counts.
- Raising an alert in GoAlert no longer delays the first notification. An alert that could not be raised or closed there is tried again, is closed where it was raised, and is only called closed when it is. This also covers alerts of a deleted system, and an alert whose raising was given up but that may have arrived there.
- An acknowledged, resolved or escalated alert and what is told to other tools and automations are stored together, so neither can happen without the other.
- `notifyUsers` accepts `notificationIds`, for a caller that must know the ids before the messages are sent.
