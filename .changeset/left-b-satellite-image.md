---
"@checkstack/satellite-common": minor
"@checkstack/satellite-backend": minor
"@checkstack/satellite-frontend": minor
---

The command that starts a satellite names the image of this server's version instead of `latest`, so a release candidate or an older server no longer hands out a satellite of another version. `createSatellite` and `rotateSatelliteToken` return the tag as `imageTag`. A development build, which has no published image, still uses `latest`.
