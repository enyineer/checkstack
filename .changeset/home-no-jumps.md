---
"@checkstack/frontend": patch
"@checkstack/frontend-api": patch
"@checkstack/triage-frontend": patch
---

Nothing above the fold moves once the real app replaces the boot loader. The shell now mounts only after every bundled plugin has registered and the caller's access facts have arrived (the loader draws the same sidebar frame meanwhile, about 100 ms after the auth swap on a fast connection, about 0.5 to 1 s throttled), so the sidebar is complete in the first frame instead of showing "Home" and "Problems" and growing. Home shows its real header ("Home", the scope switch and facts line as frames) and the verdict and queue skeletons while the triage chunk loads, keeps the lower band ("Get started", ...) back until the top band is in, and the facts line no longer pushes the body down when the first answer lands. `HomeSectionMetadata` gains `fallback` and `ExtensionComponent` gains `fallback`, the frame a lazy contribution shows while its chunk loads.
