---
"@checkstack/ui": minor
"@checkstack/satellite-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/integration-frontend": patch
---

`SettingsPageLayout` gains `emptyStateOwnsActions`: while a list is empty the header action is hidden and the empty state's call to action is the only one, so "Create satellite" no longer appears twice. Applied to Satellites, Announcements (the single button reads "Create your first announcement" while empty) and provider connections.
