---
"@checkstack/healthcheck-browser-backend": patch
---

A browser check no longer silently loses a step's screenshot. The worker waits (bounded) for the page to settle before each shot, retries a failed shot once, and falls back from a full-page or element shot to the plain viewport when it is too large. A screenshot that still cannot be kept is recorded per step (`screenshotOmitted`: `too-large`, `capture-failed`, `over-run-budget` or `page-closed`, with a sentence) and reaches the run viewer as a placeholder entry. The default budgets are now 180 KB per screenshot, 1.8 MB and 40 screenshots per run, so a typical 10-step desktop flow keeps every shot, and they fit under the run store's cap.
