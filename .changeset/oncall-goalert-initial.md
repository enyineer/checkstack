---
"@checkstack/oncall-goalert-backend": minor
---

Initial release: GoAlert as an on-call schedule provider. Adds a GoAlert connection kind (base URL plus a GraphQL API key or a username and password, secrets on the secrets platform), lists GoAlert schedules, mirrors a schedule's shifts into Checkstack, and hands pages off to a GoAlert service through its Generic API integration key.
