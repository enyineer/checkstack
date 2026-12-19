---
"@checkstack/common": patch
---

Pin `lucide-react` to the version the platform is built with. `LucideIconName` is derived from lucide's `icons` export, and later lucide releases dropped names such as `CircleAlert` from it, so an external plugin workspace that resolved a newer lucide failed to typecheck the platform packages.
