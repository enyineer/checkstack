---
"@checkstack/notification-backend": minor
---

Contribute the confirmed delivery channels for account-linking codes through `linkCodeChannelExtensionPoint`. Codes go only to these channels:
- email, sent only to the verified address auth passes;
- chat channels linked through OAuth;
- per-user chat contacts, only when they match a chat identity the user linked with a code.

The code message is sent like a transactional notification and is never logged.
