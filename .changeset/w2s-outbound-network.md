---
"@checkstack/outbound-proxy-common": major
"@checkstack/outbound-proxy-backend-api": major
"@checkstack/outbound-proxy-backend": minor
"@checkstack/outbound-proxy-frontend": minor
"@checkstack/voice-backend": minor
---

Settings > Outbound network is easier to read. The offline bundle groups the files by what they belong to ("Kokoro", with the number of files, the size and the license), and every file says what it is, for example "Voice Heart (female), American English". Certificates say until when they are valid, with subject and issuer behind "Details". The switch for a failing mirror reads "Use the original address when a mirror fails".

BREAKING CHANGES:

- A file listed through `pinnedArtifactExtensionPoint` needs a `title` that says in words what the file is. It may have a `group` ("Kokoro"); without one the `label` of the provider is used.
- `OfflineArtifact.ownerLabel` is always set, and a file that is the same on every platform is listed once, without a `platform`.
