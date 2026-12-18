---
"@checkstack/backend-api": minor
---

`NotificationPayload` gains `urgency` (`"normal"` | `"page"`) and `callFlowId`. A page is never held for quiet hours or digests; the voice channel reads `callFlowId` to pick its call flow.
