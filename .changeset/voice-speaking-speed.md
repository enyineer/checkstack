---
"@checkstack/voice-backend-api": minor
"@checkstack/voice-common": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-frontend": minor
"@checkstack/speech-neural-backend": minor
"@checkstack/speech-espeak-backend": minor
"@checkstack/speech-flite-backend": minor
"@checkstack/speech-openai-compatible-backend": minor
---

Administrators can set how fast each voice speaks on phone calls, from 70 % to 130 %, under Voice calls > Voices or with `setSpeechSpeed`. The preview plays a speed before it is saved. Engines declare `TtsEngine.speedRange` and receive `SynthesizeArgs.speed`; a library entry or voice may declare a `defaultSpeed`, and an entry a `defaultSpeedByLanguage`.

Built-in voices now start at their own speed, mostly 80 % or 90 % (German with Anna: 80 %), until you save another one. Fixed texts of call flows are prepared again at the new speed. No action is needed.
