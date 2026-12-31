---
"@checkstack/ai-backend": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-backend-api": minor
"@checkstack/voice-common": minor
"@checkstack/voice-frontend": minor
"@checkstack/common": minor
"@checkstack/ai-common": minor
"@checkstack/catalog-common": patch
"@checkstack/problems-common": patch
"@checkstack/oncall-common": patch
"@checkstack/scripts": patch
---

The phone assistant answers reliably with models that think before they answer, and sounds more natural.

- The model now hands over its answer with a tool call, so its thinking is never read to the person or taken as a decision. A model or server that does not call it is asked once more, and narration is never spoken.
- It answers normal questions like a colleague (what else is affected, who else is on call, what an error means, what to check first, small talk), says general knowledge as such, asks back when unclear, and looks things up without an extra step. A read tool can set `callAssistantFirst` for that. Answers may be 45 words long, and a step answers up to 30 questions.
- "Anything else?" is said once per call. A technical failure is no longer announced as "I don't have an answer"; "I did not understand" and "something went wrong" are different sentences.
- Every assistant turn keeps details: model, requests, HTTP status and the provider's own message, lookups, what the model wrote and why it was not spoken. Only the person called can read them.
- New "Try the conversation" in the call flow builder and `voice.tryConversation`, which run a listen step's conversation without a phone call.
- A reply may use up to 1500 tokens instead of 400.
- The builder's preview writes in the flow's language instead of always in English.
