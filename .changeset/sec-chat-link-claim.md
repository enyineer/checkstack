---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-frontend": minor
---

Team channel chat-account links are now confirmed on both sides. An unlinked click on a team channel button replies with a link and no code. The person who opens the link signed in claims the chat account with the new `claimChatLink` procedure, which stores the claim in `notification_chat_link_claims` for 15 minutes. The chat account's next click then gets a code that is bound to the claiming user and names them, and only that user can enter it. `confirmChatLink` with `clicker` no longer links anyone; it returns `expired`. A code typed into the wrong session can therefore never link a chat account to someone else.
