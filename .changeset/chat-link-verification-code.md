---
"@checkstack/notification-common": major
"@checkstack/notification-backend": minor
"@checkstack/notification-frontend": minor
---

Link chat accounts (the identity behind Acknowledge buttons) with a verification code. An unlinked click now replies, privately to the clicker, with a link and a 6-digit code issued through `coreServices.verification` and bound to the Checkstack user the alert was sent to. Only that user, signed in, can confirm the link, and only with the code, so a forwarded link is useless to anyone else. Wrong codes count down and lock the code; a correct code is single use. The settings dialog asks for the code.

The `notification_channel_link_requests` table is dropped: it held only 15-minute pending prompts, so a prompt open during the upgrade asks the person to click the button again. Linked chat accounts are untouched.

BREAKING CHANGES:
- `confirmChatLink` requires `code` (the 6-digit code from the chat reply) and returns `{ status: "linked" | "expired" | "locked" | "other-user" | "linked-to-other-user" }` or `{ status: "wrong-code", attemptsLeft }`.
- `getChatLinkRequest` no longer returns `null`; it returns `{ status: "pending", ... , attemptsLeft }`, `{ status: "other-user" }` or `{ status: "expired" }`. `ChatLinkRequestSchema` is now that union, and `ConfirmChatLinkResultSchema` is new.
