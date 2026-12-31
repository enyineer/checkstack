---
"@checkstack/ui": patch
---

`HoverFlyout` no longer closes when the pointer crosses the small gap between a rail entry and its submenu. The gap is now transparent padding of the flyout instead of a margin, so the hover never breaks on the way across.
