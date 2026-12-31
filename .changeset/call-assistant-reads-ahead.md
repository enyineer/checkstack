---
"@checkstack/ai-backend": minor
"@checkstack/ai-common": minor
"@checkstack/common": minor
"@checkstack/ui": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-backend-api": minor
"@checkstack/voice-common": minor
"@checkstack/voice-frontend": minor
"@checkstack/catalog-common": minor
"@checkstack/oncall-common": minor
"@checkstack/problems-common": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-backend-api": minor
"@checkstack/notification-common": minor
"@checkstack/notification-frontend": minor
"@checkstack/oncall-backend": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/anomaly-backend": patch
---

The phone call assistant answers faster and tells the right time.

- It reads the situation of the system, the problem and who is on call before it answers, so most questions take one model request. A read tool takes part by declaring `callAssistantFacts` in its `ai` metadata.
- It is told the current time, and lookup results say how long ago something happened and the local time of the person called. Set your time zone in the phone channel settings.
- It no longer adds "Anything else?" to an answer that ends with a question, and it says statuses in natural words.
- A notification can carry `references` and a `timeZone` for channels that look things up.
