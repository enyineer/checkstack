---
"@checkstack/outbound-proxy-backend": patch
---

Large downloads finish on slow connections. The time limit for the answer of the server no longer cuts the file, and a download that keeps making progress can resume as often as it needs.
