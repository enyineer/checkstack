---
"@checkstack/voice-sip-backend": patch
"@checkstack/voice-twilio-backend": patch
"@checkstack/speech-neural-backend": patch
"@checkstack/voice-backend-api": minor
"@checkstack/ai-backend": patch
---

Phone calls sound right at the start and while Checkstack thinks.

- A SIP call starts speaking 1.2 seconds after the phone is answered instead of 0.2, so the first words are not lost. It lets a greeting finish, for at most 3 seconds. Twilio calls start with a pause of 1 second.
- The sound while thinking no longer stutters or freezes. The natural voices synthesize on a thread of their own and SIP audio is sent from another, so speech synthesis cannot delay the audio or the rest of the server.
- The sound no longer appears as a short blip and fades out more gently.
- `assertSpeaksAfterPickup` now allows 2 seconds of silence after the answer instead of 1.
- The docs index reflects the new timing of calls.
