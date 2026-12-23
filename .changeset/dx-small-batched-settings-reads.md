---
"@checkstack/backend-api": minor
"@checkstack/backend": minor
"@checkstack/test-utils-backend": minor
"@checkstack/notification-backend": patch
---

Opening Home or a notification page no longer reads the stored channel settings one row at a time. The notification pages made about 50 database reads (the enabled flag, the settings, the layout and the person's own choice, once per channel, some of them twice); they now make one or two. Nothing changes for operators: the stored rows, their versions and the answers are the same, and the upgrade needs no action.

Plugin authors: `ConfigService` has a new `getMany({ entries })` that reads several rows of one shape in a single query and answers what `get` answers for each. A test double that implements `ConfigService` by hand needs the method too (`createMemoryConfig` from `@checkstack/test-utils-backend` has it). Use `getMany` wherever a page needs one row per item of a list.
