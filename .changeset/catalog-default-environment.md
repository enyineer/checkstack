---
"@checkstack/catalog-common": major
"@checkstack/catalog-backend": minor
---

Organization default environment. Environments gain an `isDefault` flag (at most one environment is the default, enforced by a partial unique index), and the new `setDefaultEnvironment` procedure (`{ environmentId: string | null }` -> `{ defaultEnvironmentId }`) sets or clears it in one transaction and broadcasts `catalog.changed`. It is an org-wide setting, so only the global environment-manage rule authorizes it (`instanceAccess: { global: true }`); a team grant on one environment does not. It is exposed to AI agents as a mutate tool.

BREAKING CHANGES:
- `EnvironmentSchema` output gained the required `isDefault: boolean` field. Code that builds `Environment` objects by hand (fixtures, mocks) must set it.

State and scale:

1. Where the state lives: the new `is_default` column of the catalog `environments` table (Postgres).
2. Same answer on every pod: yes; it is read from that table like every other environment field.
3. Duplicated anywhere: no.
