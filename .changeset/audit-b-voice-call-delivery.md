---
"@checkstack/notification-frontend": patch
"@checkstack/voice-backend": minor
"@checkstack/voice-backend-api": minor
"@checkstack/voice-common": patch
"@checkstack/notification-backend": minor
"@checkstack/notification-backend-api": minor
"@checkstack/notification-common": minor
"@checkstack/oncall-backend": minor
---

Phone calls about alerts are reported as they really ended, and more of them get through.

- The delivery log and the timeline of an on-call alert show whether somebody picked up the phone, with the reason when nobody was reached. Before, a call counted as delivered as soon as it was queued.
- A call that finds the line busy, or that the phone provider cannot place, is made again up to two times.
- A call that was not needed anymore is described as such in the API: `getDeliveryAttempts` returns it as `success` with the reason in `errorMessage`.
- A phone gets one call at a time. Several alerts for the same person are announced in one call instead of ringing one after the other.
- A waiting call is not made when somebody already took care of the alert, or when it could not start within 15 minutes. The other alerts of that call still get theirs. A call whose job was lost is queued again.
- An on-call alert uses the default call flow of the team that owns the system.

For plugin authors: a notification channel may answer `pending: true` and report the outcome later through `deliveryReportServiceRef`; `DirectAcknowledgeService.isStillNeeded` and the optional `isStillNeeded` of an acknowledge action say whether an alert is still open; `NotificationPayload.teamId` names the responsible team; `voice.call.finished` carries `detail` and `willRetry`, and the status `not_needed` for a call that was not placed because the alert was already taken care of.
