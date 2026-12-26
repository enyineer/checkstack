---
"@checkstack/auth-backend": minor
"@checkstack/auth-common": minor
---

The last administrator can no longer be deleted or lose the Admin role, whoever it is. The server checks it in the same transaction as the change, so two requests at the same time cannot remove both of the last two.

The texts of roles, access answers and the API reference say "for everyone whose role allows it" instead of "global permission", and `aiToolsSettingsPage` describes the new settings page "AI tools".
