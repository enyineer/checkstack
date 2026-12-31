---
"@checkstack/notification-smtp-backend": minor
---

Email digests are sent as one message with an HTML section list and a full plain-text part. Every email gets a stable `Message-ID`, and incident and maintenance updates reference the first message with `In-Reply-To` and `References` so mail clients group them.
