---
"@checkstack/announcement-frontend": patch
---

Home sends the active-announcements read once per page load. The announcement cards refetched on every mount, so the app's one remount after sign-in state loads sent the request twice.

Each announcement banner names its controls after the announcement ("Details of <title>", "Dismiss <title>") and the details toggle reports whether it is expanded, so with several banners a screen reader user knows which one a button acts on.
