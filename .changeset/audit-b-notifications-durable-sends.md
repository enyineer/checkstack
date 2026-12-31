---
"@checkstack/notification-backend": minor
"@checkstack/notification-common": patch
---

Notifications survive a restart of the server that sends them.

Who still has to be messaged is stored before the first message goes out. If a server stops in the middle, another one finishes within a few minutes, for people and for team channels. A repeated call with the same key finishes what is open and returns what was delivered, so an on-call page that was interrupted is no longer counted as answered by nobody.

- Channels are messaged side by side, so one slow channel no longer delays everyone after it.
- A page that reaches a person only in the app now says so in its deliveries, instead of looking like a complete success.
- A team channel no longer gets "down" after "recovered" when an older message is tried again.
- An alert to a team channel that was cut off while it was being sent is finished, also when it belongs to a thread such as an incident.
