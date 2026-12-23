---
"@checkstack/script-packages-backend": patch
"@checkstack/satellite": patch
---

Scripts that import npm packages no longer fail right after a start. A new container has no packages on its disk yet, and an event that waited in the queue, or a check that was due, ran its script before they were there. Such a script now waits up to two minutes for the packages.
