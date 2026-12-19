---
"@checkstack/announcement-frontend": minor
"@checkstack/announcement-common": minor
"@checkstack/announcement-backend": patch
"@checkstack/ai-backend": patch
---

The announcement editor is a full page instead of a dialog: **New announcement** opens `/settings/announcements/new` and a row's edit action opens `/settings/announcements/<id>/edit` (new `create` and `edit` sub-routes of the Announcements settings page, under it in the breadcrumbs). The page has four sections: **Message** (title, Markdown message, severity with a short explanation of each level), **Where it shows** (placement and audience), **Schedule** (show or hide, start and end time, and the status it will have once saved) and a live **Preview** of the banner and the Home card. Save is never disabled: missing title or message, an end before the start or an unparseable time are listed in the save bar with jump links. Placement and audience read the same everywhere now: **Banner and Home**, **Banner only**, **Home only**, and **Everyone** or **Signed-in users**. Reordering, deleting and dismissing are unchanged. The docs index now reflects the new labels and editor.

The announcement editor can now remove a saved start or end time: `updateAnnouncement` accepts `null` for `startsAt` / `expiresAt` to clear it (omitting a field still keeps the saved value).
