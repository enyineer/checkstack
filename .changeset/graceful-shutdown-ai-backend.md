---
"@checkstack/ai-backend": patch
---

End active AI chat streams cleanly on a graceful backend shutdown: each stream gets a final "server restarting" event and `[DONE]` instead of being cut after the request drain. Also stop the proposal-expiry sweep timer.
