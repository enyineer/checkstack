---
"@checkstack/ai-common": major
"@checkstack/ai-backend": major
---

Remove the unused `ai.deleteConversation` procedure and its store method. Conversations are archived, never hard-deleted.

BREAKING CHANGES:
- `ai.deleteConversation` is removed from `aiContract` (and the SDK). Use `ai.archiveConversation`.
