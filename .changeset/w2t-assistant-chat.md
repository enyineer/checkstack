---
"@checkstack/ai-common": major
"@checkstack/ai-backend": major
"@checkstack/ai-frontend": minor
---

Deleting a chat with the assistant now really deletes it, together with its messages. Before, "Delete" only archived it. Chats that an earlier version archived are kept by the upgrade: the chat list shows "Archived chats" as long as there are any, and each one can be restored or deleted for good. No data migration is needed.

- A failed answer is shown once, in full, under the question. "Try again" asks the same question without storing or showing it twice. It is not offered when the failed answer already changed something.
- A proposed change is described in the words of the screens: "Changes data" or "Deletes data", and "Runs every: 1 minute, 2 minutes" with old and new below each other on a phone.
- On a phone and in the side panel the chat starts at the top of the screen; the old chats and the settings open with one tap, and no select cuts its label.
- An answer that is still coming in no longer lands in another chat that was opened in the meantime, and going back to a chat after "New chat" opens it again.
- Errors of a single step are shown in full.

BREAKING CHANGES:

- `ai.archiveConversation` is removed. Use `ai.deleteConversation`, which deletes the chat and its messages. The 0.x API refuses `archiveConversation` with an explanation instead of deleting anything.
- `ProposeResult.diff` and the `diff` of the confirm and applied cards in the chat stream are now `changes`: rows of `{ label, before, after, multiline }` in words. A tool still returns `diff` from its dry run, and may add `label` and `schema` to a field.
