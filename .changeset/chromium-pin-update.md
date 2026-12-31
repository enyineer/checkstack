---
"@checkstack/healthcheck-browser-backend": patch
---

The `-browser` images no longer pin a Chromium build. They install Debian's current Chromium at build time and record the installed version in `/etc/checkstack/chromium-version`.
