---
"@checkstack/satellite-backend": minor
"@checkstack/satellite-backend-api": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/catalog-backend": patch
"@checkstack/satellite-common": patch
---

Satellites and their results stay in line with the server:

- Editing or pausing a check, renaming a system and changing an environment reach connected satellites at once.
- While the checks of a satellite cannot be read, it keeps the ones it has, and the server tries again until it can send the new ones.
- Deleting a satellite removes it from every check, also when it was the only one. Such a check runs on the server again. Leftovers of satellites deleted earlier are removed when the server starts.
- A run is recorded at the time the satellite measured it, even when it arrives late or the satellite's clock is wrong, and a result that is sent twice counts once. A satellite from before 1.0 does not send the age of a result, so its runs keep the time they arrive.
- A run still counts when a secret of its check cannot be read. It is then stored without its details.
- A satellite no longer runs checks of a system that was just deleted, and always gets the new name of a renamed one.
- A script sandbox policy that changes while a satellite connects always applies.
- Raw responses of a failed check on a satellite are no longer stored.

For plugin authors: `SatelliteCheckBridge` has the new method `getAssignedCheck({ satelliteId, configId })`.
