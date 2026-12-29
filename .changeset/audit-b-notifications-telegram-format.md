---
"@checkstack/notification-telegram-backend": patch
---

Telegram messages with overlapping bold and italic text arrive.

Telegram refused such a message, and the alert was lost. If Telegram still cannot read the formatting of a message, Checkstack sends it again as plain text.
