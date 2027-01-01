---
"@checkstack/common": patch
"@checkstack/healthcheck-mail-roundtrip-backend": patch
"@checkstack/voice-speech-prefetch": patch
---

Take the same version ranges of `lucide-react`, `nodemailer` and `pg` as the
other packages, so that an update never installs a second copy of them.
