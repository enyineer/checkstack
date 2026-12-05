---
"@checkstack/auth-common": minor
"@checkstack/satellite-common": minor
---

`auth.createApplication` and `satellite.createSatellite` are now exposed to AI agents as `mutate` tools. Their one-time secret / connection token is redacted from the result the model sees (via `projectResult`); the operator reveals or rotates it in the UI. `regenerateApplicationSecret`, `rotateSatelliteToken` and `createCredentialUser` stay excluded.
