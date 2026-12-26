---
"@checkstack/frontend": patch
"@checkstack/catalog-frontend": patch
---

The top bar no longer runs past the screen edge on a phone. On pages with a time range (Signals, health checks, ...) and an instance that has environments, the environment picker, time range, assistant, bell and account button were 6px wider than a 375px viewport, so the whole page scrolled sideways. On narrow screens the environment and time-range pickers now drop their chevrons, the time-range label is bounded, and the control cluster can shrink (`min-w-0`) instead of overflowing.
