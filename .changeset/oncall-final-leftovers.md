---
"@checkstack/oncall-common": minor
"@checkstack/oncall-backend": minor
"@checkstack/oncall-frontend": minor
---

Close the on-call leftovers before 1.0. BREAKING CHANGES: `createPolicy` and `updatePolicy` return `{ id, warnings }`, `Attachment` carries `hasServiceSecret`, `Page` carries `notifiedMe`, and `updateSchedule` accepts `providerId`.

Security: naming a secret as an attachment's alert service key now follows the secrets platform's use rule (a service, the global schedule manage rule or `secrets.secret-reference.operate`, inside the caller's secrets read scope, and the secret must exist); a team manager can no longer send an arbitrary secret to an external alert API. Only a schedule whose provider can raise alerts takes one. New `listUsableServiceSecrets` and a service key picker in the attach editor.

A person you page may acknowledge that page without the operate rule (`acknowledgeNotifiedPage`, used first by the chat button and the phone key); the policy editor and the save warn about people a policy reaches who lack the page operate rule. A policy may only name people the caller may read (user directory boundary). Expired pages close the external alert, and an incident resolving or being deleted resolves its pages. The policy editor has a call-flow picker per level, read through the voice contract. A mirrored schedule can be moved to another connection, schedule or external provider, and the verified-email index pages through every user.

State and scale: no new state; pages, timeline events and attachments stay Postgres rows, and every read answers the same on every pod.
