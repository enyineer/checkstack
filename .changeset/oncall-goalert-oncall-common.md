---
"@checkstack/oncall-common": minor
---

Adds the external-provider procedures to the on-call contract (`listScheduleProviders`, `listProviderConnections`, `listProviderSchedules`, `listExternalPeople`, `setExternalUserMapping`) and their schemas. Setting a mapping needs the global manage rule, because a mapping is shared by every schedule on the same provider connection.
