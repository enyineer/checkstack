---
"@checkstack/ai-backend": patch
---

Closing the browser tab no longer loses an assistant answer.

The answer is finished and stored in the conversation, and the tokens it used count toward the spend cap. When the server restarts in the middle of an answer, the steps that were already finished are kept. The assistant also no longer makes the same change twice when the model asks for it twice at once.
