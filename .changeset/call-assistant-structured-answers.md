---
"@checkstack/ai-backend": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-backend-api": minor
"@checkstack/voice-common": minor
"@checkstack/voice-frontend": patch
---

The phone assistant answers reliably with models that think before they answer, and sounds more natural.

- The model now hands over its answer with a tool call, so its thinking is never read to the person or taken as a decision. A model or server that does not call it is asked once more, and narration is never spoken.
- It answers questions about the problem from what the call already knows, replies to remarks about the call itself, and follows new rules and examples for natural English and German. The built-in sentences around its answers are reworded. Your call flows do not change.
- The call's history says why there was no answer (not understood, empty, unusable, claimed a change, refused, answer not offered, cut off).
- A reply may use up to 1500 tokens instead of 400.
- The builder's preview writes in the flow's language instead of always in English.
