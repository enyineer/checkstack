---
"@checkstack/secrets-common": minor
"@checkstack/secrets-backend": minor
"@checkstack/secrets-frontend": minor
"@checkstack/gitops-common": minor
"@checkstack/gitops-backend": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/automation-backend": minor
"@checkstack/integration-backend": minor
"@checkstack/telemetry-backend": minor
---

Secrets become team-scoped, get a rotation policy and show where they are used.

- `secrets.secret` is team-scopable (keyed by secret name). New `createSecret` (optional owner `teamId`); `setSecret`, `updateSecretPolicy`, `markSecretRotated` and `deleteSecret` authorize per secret; list reads are type-scoped. Grants and policy rows are removed when a secret is deleted.
- Per-secret `rotateEveryDays` with `ok` / `due` / `overdue` / `unknown` status, stored in Checkstack's own `secret_policy` table (new migration). Read-through backends such as Vault use Checkstack's recorded `rotatedAt`.
- New `secretReferenceExtensionPoint`: health checks, automations, integration connections, telemetry sources and GitOps report `${{ secrets.NAME }}` references; `getSecretUsage` lists the ones the caller can see and counts the rest.
- `getBackendConfig` returns the last connection check (`lastCheck`).
- The Secrets route declares a team `manageCapability`; Settings > Organization > Secrets is registered as a settings descriptor.
- GitOps secret procedures are deprecated proxies and excluded from AI exposure.

BREAKING CHANGES:

- `deleteSecret` now takes `{ name, force? }` and rejects (CONFLICT) a secret that is still referenced, including references the caller cannot see, unless `force: true`.
- `setSecret` and `deleteSecret` now authorize against the secret's team grants (`idParam: "name"`); callers without the global `secrets.secret.manage` rule need a grant on that secret.
- `listSecrets` items gain `rotateEveryDays`, `rotatedAt`, `rotationStatus` and `nextRotationAt`.
