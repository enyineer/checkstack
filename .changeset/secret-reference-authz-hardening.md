---
"@checkstack/secrets-common": minor
"@checkstack/secrets-backend": patch
"@checkstack/healthcheck-common": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/automation-common": patch
"@checkstack/automation-backend": patch
---

Harden secret use and related write paths. Existing configurations, automations and assignments keep saving and running unchanged; only newly added references and newly attached configurations are checked.

- `secrets-common`: new access rule `secrets.secret.use.manage` ("Reference secrets in configurations you author"), NOT granted by default, plus the pure `authorizeSecretReferences` write-time decision. Adding a `${{ secrets.NAME }}` reference (or a bare name in a `secretEnv` mapping) that the stored version did not already contain now requires the global manage rule of the resource being saved or `secrets.secret.use.manage`; otherwise the save fails with `FORBIDDEN` naming the secret. Wildcard admins and trusted services (GitOps apply) are unaffected. To let a team-scoped manager add secret references, grant their role `secrets.secret.use.manage`. `maskSecretsDeep` no longer flattens non-plain objects (such as `Date`) while masking.
- `healthcheck-backend`: enforces the rule on `createConfiguration`, `updateConfiguration` and `createAndAssign`. `associateSystem` now also requires read access to the attached configuration (global configuration read/manage or a team grant on it) when it attaches a configuration not yet assigned to that system; updating an existing assignment is unchanged. `getHistory` / `getRunStats` omit runs of team-private systems and configurations the caller cannot read (public data unchanged). Strategy and collector config secrets inflated for a run are now masked out of stored run results and error messages, like `secretEnv` values.
- `automation-backend`: enforces the rule on `createAutomation` / `updateAutomation`. `updateAutomation` now re-checks bind authority for the automation's existing `runAs` service account when the definition changes (name / group / status edits and unchanged definitions are not affected), so a caller who could not bind that account can no longer rewrite what it runs.
- `secrets-backend`: `getBackendConfig` returns the Vault connection metadata (address, mounts, role, namespace) only to `secrets.secret.manage` holders, wildcard admins and services.
- `healthcheck-common` / `automation-common`: `accessNote`s document the handler-enforced rules.
