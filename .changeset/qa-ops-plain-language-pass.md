---
"@checkstack/backend-api": minor
"@checkstack/notification-backend-api": minor
"@checkstack/notification-common": minor
"@checkstack/voice-common": minor
"@checkstack/voice-backend-api": minor
"@checkstack/notification-smtp-backend": minor
"@checkstack/ai-backend": patch
"@checkstack/ai-common": patch
"@checkstack/ai-frontend": patch
"@checkstack/automation-backend": patch
"@checkstack/automation-common": patch
"@checkstack/automation-frontend": patch
"@checkstack/integration-frontend": patch
"@checkstack/notification-backend": patch
"@checkstack/notification-frontend": patch
"@checkstack/oncall-backend": patch
"@checkstack/oncall-frontend": patch
"@checkstack/voice-backend": patch
"@checkstack/voice-frontend": patch
"@checkstack/notification-backstage-backend": patch
"@checkstack/notification-discord-backend": patch
"@checkstack/notification-gotify-backend": patch
"@checkstack/notification-pushover-backend": patch
"@checkstack/notification-slack-backend": patch
"@checkstack/notification-teams-backend": patch
"@checkstack/notification-telegram-backend": patch
"@checkstack/notification-webex-backend": patch
"@checkstack/notification-webhook-backend": patch
"@checkstack/voice-sip-backend": patch
"@checkstack/voice-twilio-backend": patch
---

Plain-language pass over automation, integrations, notifications, the assistant, on-call and voice, from the pre-release visual QA.

- Phone providers (SIP, Twilio) and the OpenAI-compatible connection are grouped into sections with plain labels and help; protocol fields sit under "Advanced". Settings validation messages are plain sentences.
- Notification channel setup shows the real Acknowledge button address with a Copy button instead of a plugin-id placeholder. Failed sends use one shared wording (`describeDeliveryError`), so a DNS or connection failure never reaches a person as `getaddrinfo ENOTFOUND`.
- Email: the SMTP username is a plain field instead of a masked secret. A data migration (version 3) decrypts the stored username; nothing is lost. `@checkstack/backend-api` exports `withDecryptedField` for such migrations.
- Automation run detail: readable timestamps, no `trigger.payload` or step-id jargon, a breadcrumb that names the automation. Editor summaries read as sentences.
- On-call: unified timeline order and time format, readable time zones, clearer escalation labels, the page notification says "View on-call page" and never falls back to a raw system id.
- Voice: call script preview describes steps in words, "step" replaces "node", settings sections are reachable through tabs.
- Assistant: labeled change mode, a "Connect an AI provider" action when no connection exists, "Assistant skills" title.
- American English throughout ("canceled", "organization", "behavior").
