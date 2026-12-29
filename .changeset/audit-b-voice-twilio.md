---
"@checkstack/voice-twilio-backend": patch
---

Fix two problems of Twilio calls.

- The `#` key works in call flows like any other key.
- Many calls at the same time, or a slow assistant, no longer use up the database connections of a server.
