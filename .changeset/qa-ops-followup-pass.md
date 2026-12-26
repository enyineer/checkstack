---
"@checkstack/ai-frontend": patch
"@checkstack/ai-backend": patch
"@checkstack/automation-frontend": patch
"@checkstack/oncall-common": patch
"@checkstack/oncall-frontend": patch
"@checkstack/voice-frontend": patch
"@checkstack/voice-common": minor
"@checkstack/voice-backend": patch
"@checkstack/notification-frontend": patch
"@checkstack/notification-common": patch
"@checkstack/notification-backend-api": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/voice-sip-backend": patch
---

Second plain-language and layout pass: the call flow list names the owning team ("Team: Payments", "Default for Payments") and wraps long names, a call step that loops back to itself reads "Repeats this step" instead of drawing a box around the card, flow editor units sit beside their fields, the problem list is a card and the language switch is labelled, the On-call pages empty state offers to set up an escalation policy (the page and its menu entry are now "On-call pages"), skill chips say "Built-in" and what a skill is used by, the assistant's example prompts wrap on phones, the automation event data scrolls instead of clipping, and the Artifacts state filter matches the Runs filter.

The voice provider settings view now lists which secret fields hold a stored value (`storedSecretFields`), so a fresh SIP provider no longer claims a password is already stored. The notifications inbox shows unread conversations next to the total, styles its action links as links and no longer paints the delete button red on every card.
