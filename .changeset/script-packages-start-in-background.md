---
"@checkstack/script-packages-backend": patch
---

The server no longer waits for the script packages before it is ready. With an unreachable package registry the start could take more than two minutes; the packages are now put in place in the background, and scripts wait for them. A failed re-install is also reported at once instead of after two minutes.
