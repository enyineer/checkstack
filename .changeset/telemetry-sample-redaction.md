---
"@checkstack/logstream-backend": patch
---

Credentials are redacted from the sample line of a log pattern and of a "new
pattern" event before they are stored. Samples stored earlier are redacted
automatically after the upgrade. Masking a very long line now takes linear time.
