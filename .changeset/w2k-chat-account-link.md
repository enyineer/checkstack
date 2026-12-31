---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": patch
"@checkstack/notification-frontend": patch
"@checkstack/settings-frontend": patch
---

The link a chat button sends opens the right place again. Pressing Acknowledge in Slack, Discord or Telegram without a linked account opened the Channels tab, where nothing asked for the account, so nobody could finish linking it. The link now opens the Schedule tab with the question "Link this account". A person who has to sign in first comes back to the same tab with the same link.
