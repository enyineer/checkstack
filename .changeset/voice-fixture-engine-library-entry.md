---
"@checkstack/voice-backend": patch
---

The end-to-end fixture text-to-speech engine now declares the library entry it belongs to, so previewing a voice of the installed fixture entry finds its engine instead of failing with "No text-to-speech engine is registered". Test-only engine (never registered in production).
