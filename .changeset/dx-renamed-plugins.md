---
"@checkstack/backend": minor
"@checkstack/backend-api": minor
"@checkstack/auth-backend": minor
"@checkstack/pluginmanager-common": minor
"@checkstack/pluginmanager-frontend": minor
"@checkstack/test-utils-backend": patch
---

A plugin that was renamed keeps its data.

`previousPluginIds` never worked: the plugin started with empty tables next to its old ones. The old tables, their migration history, the stored settings and what roles and teams were granted now move to the new id automatically, on the next start or when the new version is installed. Where an earlier version already created an empty set of tables, it is put aside and the old data is used. Nothing is dropped.

If both the old and the new id hold data, nothing is changed and the plugin keeps running. Administrators see a banner with two buttons to choose which data to use; the other data stays in the database.

For plugin authors: ids that other plugins store about yours (strategies, actions, source types, widgets) are not renamed. Keep them stable.
