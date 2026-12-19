---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-frontend": minor
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
---

Team channels reach parity with personal channels.

- Edit a team channel in place (name, address, schedule). A changed address is unverified at once and a fresh code is sent to it, exactly like a new channel; secret fields left blank keep the stored value. `updateTeamChannel` now returns `{ code? }`.
- Each team channel has its own schedule: instant, hourly or daily digest, and quiet hours with a critical bypass. Held alerts reuse the personal digest machinery (`notification_digest_items`, the same flush job and decision).
- Alerts that offer an Acknowledge button carry it to team channels whose type supports buttons. A click acts as the Checkstack user linked to the clicking chat account; an unlinked click gets a link code bound to (and rate-limited per) the clicker, never per channel.
- Team members who are not managers see the Channels and Following cards read-only. `getTeamChannelAccess` returns `canView` next to `canManage`; `auth.isManagerOfTeam` returns `isMember`.
- The external-audience fan-out of `notifyFollowers` (status page email subscribers) is deduplicated by idempotency key across pods (`notification_audience_dispatches`).
- `notification.proposeTeamChannel` accepts a `schedule` and keeps blank secrets on an edit.
