---
"@checkstack/voice-common": minor
"@checkstack/voice-backend-api": minor
"@checkstack/voice-backend": patch
"@checkstack/voice-sip-backend": patch
"@checkstack/voice-twilio-backend": patch
"@checkstack/ai-backend": patch
---

Phone calls cope with people talking near the phone. A turn is held open for at
most about 6 seconds after the caller's first words, voices much quieter than
the caller neither extend, interrupt nor join an answer, and after a turn that
ran into the limit or two false interruptions the call stops reacting to voice
while it thinks or talks. A step not understood twice in a row names its keys.
Waiting phrases are neutral and are said only when an answer takes about 1.8
seconds. Ringing and answered are stored in order without holding the call up.
Words heard while the call waits or talks are no longer cut to their last 0.3
seconds for speech engines that transcribe whole recordings.
The documentation index reflects the new call pages.
