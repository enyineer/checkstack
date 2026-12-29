---
"@checkstack/tracestream-common": patch
"@checkstack/tracestream-backend": patch
---

Traces with a late error are kept, and span durations are what the sender measured.

- A trace that was sampled out is decided again when a later step failed or made it longer. A slow trace whose first step arrives last is no longer lost.
- A step from a machine whose clock is far off keeps its real duration instead of 0 ms.
- One step the database refuses, for example because of its text, no longer takes the other steps of the same delivery with it.
