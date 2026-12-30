---
"@checkstack/automation-backend": major
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
---

The AI analysis step now requires its service account to hold the permission to use the assistant.

BREAKING CHANGES:
- A service account that runs `automation.ai_analyze` needs `ai.chat.read`. Accounts of automations that already have such a step are given the role "AI steps in automations" during the upgrade. Give the permission to accounts you set up for this step from now on.
- Saving an automation now refuses a step its service account may not run, as it already did for triggers.
