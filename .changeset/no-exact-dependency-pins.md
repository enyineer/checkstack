---
"@checkstack/common": patch
"@checkstack/healthcheck-browser-backend": patch
"@checkstack/healthcheck-mail-roundtrip-backend": patch
"@checkstack/voice-speech-prefetch": patch
---

Take version ranges of `nodemailer`, `pg` and Playwright like the other
packages, so that an update never installs a second copy of them, and pin
`lucide-react` to 1.96.0.
