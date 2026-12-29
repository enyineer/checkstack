---
"@checkstack/voice-backend": patch
"@checkstack/voice-common": patch
---

Fix optional phone provider settings that could not be removed.

Emptying an optional field, such as the Twilio API key SID or the SIP public address, and saving now removes it. A blank password or token still keeps the saved one.

The connection check of a phone provider that calls a number accepts only valid numbers, calls at most once every half minute per person, and is recorded like a test call.
