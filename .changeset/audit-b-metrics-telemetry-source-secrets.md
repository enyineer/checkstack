---
"@checkstack/telemetry-backend": patch
"@checkstack/telemetry-common": patch
"@checkstack/metricstream-backend": patch
"@checkstack/k8s-events-common": patch
---

Telemetry sources only send stored secrets where they belong.

Changing the address of a source, or testing it with another address, no longer reuses the stored token unless you may use secrets in general. Enter the token again instead. Adding a `${{ secrets.NAME }}` reference needs the global source manage rule or the permission to use secrets, for a test as well as for a save. A source that makes data from another stream needs manage access to that stream.

Secret references in sources now show up in the usage list of the secret, and they also resolve for sources that run on a satellite.
