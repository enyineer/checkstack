---
"@checkstack/voice-common": minor
"@checkstack/voice-backend-api": minor
"@checkstack/voice-backend": patch
"@checkstack/ai-backend": patch
---

A phone call no longer acknowledges an alert by mistake. A spoken answer takes
an alert only when the words plainly say so: a refusal or indifference leaves it
open, a request to hang up ends the call, and anything unclear gets the one
question "Shall I mark the alert as taken?". Hanging up is understood in natural
wording in English and German.

Calls also answer faster and more to the point: the lookups start while the
phone rings, a slow lookup is reused instead of repeated, a turn has at most two
rounds of lookups, days are worded in the person's time zone, and the assistant
answers only what was asked.

Conversation engines may implement the new optional `prepare` method to read
ahead for a call. The docs index reflects the updated call flow and voice pages.
