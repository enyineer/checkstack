---
"@checkstack/backend-api": minor
"@checkstack/backend": minor
---

Add generic verification codes as a platform service, `coreServices.verification`. A plugin issues a 6-digit code bound to the signed-in user, a purpose and a subject (`issue({ userId, purpose, subject, requester, action })` returns `{ challengeId, code, expiresAt, message }`), delivers it itself, and confirms what the user types (`confirm({ userId, purpose, challengeId, code })`). Codes are stored as a peppered HMAC in the new core `verification_challenges` table, expire (default 10 minutes), lock after `maxAttempts` wrong entries (spent atomically in Postgres), are single use, and a re-issue replaces the open code. Issue rate limits (5 per hour per user, 3 per hour per subject) live on the shared platform cache. Every outcome is written to the `verification_events` audit table; an hourly core job sweeps expired codes and events older than 90 days. `buildVerificationMessage` words the message so it names who asked.

Harden internal JWT verification: internal tokens are now stamped with the `checkstack:internal` issuer, and verification rejects any token that carries an audience, a foreign issuer or no expiry. Tokens minted before the upgrade (no issuer) stay valid until they expire.

`NotificationContactResolution`'s `user-config` variant gains `fallbackToEmail`, for strategies that can reach a user without the configured field.
