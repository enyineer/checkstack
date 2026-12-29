---
"@checkstack/voice-backend": minor
"@checkstack/voice-common": patch
"@checkstack/voice-sip-backend": patch
"@checkstack/secrets-backend": patch
"@checkstack/secrets-backend-api": minor
"@checkstack/storage-backend": patch
---

Saved secrets of phone providers and speech servers stay at their address.

- When you change the address a saved password or API key is sent to, Checkstack asks for it again, unless you may use secrets. Naming another saved secret needs that right too.
- Secrets that the platform manages for itself cannot be named in any settings.

`assertSettingsSecretUse` in `@checkstack/secrets-backend-api` makes this check for any plugin with connection settings.
