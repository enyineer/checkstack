---
"@checkstack/voice-twilio-backend": patch
---

Twilio calls wait at most 10 seconds for the assistant, so Twilio no longer ends the call while it waits.
