---
"@checkstack/ui": minor
"@checkstack/frontend": patch
"@checkstack/navigation-frontend": patch
---

The navigation rail's submenus close when you click a link in them. They were pure CSS (hover / focus-within), so the pointer still hovering and the focused link kept them open over the page. The new `HoverFlyout` in `@checkstack/ui` closes the flyout after a link is followed or on Escape, and opens it again on the next hover. The rail's section menus and its Starred / Recent menu both use it.
