---
"@checkstack/voice-common": minor
"@checkstack/voice-backend-api": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-frontend": minor
"@checkstack/voice-sip-backend": minor
"@checkstack/voice-twilio-backend": minor
"@checkstack/ai-backend": minor
"@checkstack/scripts": patch
---

Spoken conversations with the call assistant work better, and callers hear a quiet sound while Checkstack thinks.

- Answers in ordinary prose are spoken, and the assistant knows what was said earlier on the call.
- The assistant treats the announced problem as real and no longer reports that a system does not exist.
- An answered question no longer uses up the step's retries, and the call asks "Anything else?" instead of repeating the whole prompt.
- When the assistant has no answer, the call says so and asks again; the call history shows why.
- A thinking sound is played while an answer is worked out (Settings > Voice calls > Assistant).
- Speech recognition is told the names that occur in the call.
- The default time for the assistant is 12 seconds (was 6).
- The flow builder warns when "Not understood" of a phrase-only Listen step hangs up.
- Providers: `CallConversationEngine.respond` receives `history`, `VoiceProviderHost` has `thinkingSound()`, `PlaceCallArgs` carries `thinkingSound`, and `FlowNodeRunContext.messages` has three new messages (the flow node scaffold test includes them). The Twilio provider adds the `wait` and `thinking.wav` webhooks and a database column.
