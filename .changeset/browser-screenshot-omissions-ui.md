---
"@checkstack/ui": patch
---

The result viewer's screenshot strip draws a placeholder tile (same size as a picture, with the reason, e.g. "No screenshot: larger than the 180 KB limit") for a screenshot that was not kept, instead of leaving it out. The lightbox steps over placeholders.
