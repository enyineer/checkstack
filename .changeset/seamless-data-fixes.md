---
"@checkstack/script-packages-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/auth-backend": patch
"@checkstack/integration-script-backend": patch
"@checkstack/ui": patch
"@checkstack/backend": patch
"@checkstack/automation-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/queue-backend": patch
"@checkstack/cache-backend": patch
---

Four upgrade steps that lost something on a real 0.149.0 database now move everything over:

- Script package archives stored in Postgres are imported. The import looked for the old table under a wrong name, so every package had to be downloaded again, which fails without internet access.
- Every notification subscription becomes a follow. The alert types converted at the same time and could deadlock; the one that lost kept no followers until the next start. The conversion is one statement per alert type now and runs one at a time across instances.
- The members of an untouched "Users" role move to Viewer, as announced. The role counted as customized because it held the permission of the removed catalog views. An instance that went through a release candidate is repaired on its next start.
- A script step that returns `{ externalId }` reports its reference again.

An upgrade that is rolled out pod by pod disturbs less:

- Several pods of the new release can start at the same moment. Before, they could collide while creating the built-in roles or the plugin list, and all but one exited and had to be restarted.
- Pods that start together wait until the script package archives are moved. Before, a pod that did not wait could stay without its packages until the next start, and scripts failed on it.
- As long as a pod of the old release still runs, people keep their access and their messages on it. The converted grants stay readable for it, somebody who registers through it gets the Viewer role, and a stored setting keeps its old version until somebody saves it.

Found on the way:

- The queue and cache settings show the stored connection again instead of an empty form.
- The example automations for health checks, maintenances and catalog metadata are offered again. They were checked before the actions they use existed.
- A problem of a check that could not run names its environment instead of showing an id.
- A plugin installed for an older release appears in the list of what changed, with the way to fix it.
