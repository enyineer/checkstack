---
"@checkstack/notification-frontend": minor
"@checkstack/notification-common": minor
---

Team channels are set up on their own pages instead of inline forms on the team page. The team page now lists each channel compactly (icon, name, type, destination, schedule, last delivery and a Verified, Waiting for code, Off or Error state) with **Add channel**, **Edit** and **Remove**. **Add channel** opens `/notifications/teams/:teamId/channels/new`, a step-by-step page on the connector setup kit: Type, Destination (name, destination picker and address form), Verify (send the code, type it back, send again after a short cooldown) and Delivery (instant or digest, quiet hours). The save bar names the next action: **Send code**, **Confirm channel**, **Save**. **Edit** opens `/notifications/teams/:teamId/channels/:channelId` with the type fixed, the same sections and an on/off switch; a changed address reads **Save and send code** and sends a new code. Leaving with unsaved input, or after adding a channel whose code is not confirmed yet, asks first. The old inline add and edit forms are removed.

`@checkstack/notification-common` adds the routes `notificationRoutes.routes.teamChannelNew` and `teamChannelEdit`, placed below the team's route in the breadcrumbs.
