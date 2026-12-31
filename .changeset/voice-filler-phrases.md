---
"@checkstack/voice-common": minor
"@checkstack/voice-backend-api": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-frontend": minor
"@checkstack/voice-sip-backend": minor
"@checkstack/voice-twilio-backend": minor
"@checkstack/ai-backend": patch
---

A phone call now says a short phrase such as "One moment, let me check." when the assistant needs more than a second for its answer, and one more when it takes much longer. The phrases are prepared ahead in the voice and language of the call, are never cut off by the answer, and can be turned off with **Say a short phrase first** under Settings > Voice calls > Assistant. Third-party phone providers get them as the optional `PlaceCallArgs.fillers`. The docs index of the assistant includes the description.
