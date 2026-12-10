---
"@checkstack/dev-server": minor
"@checkstack/backend": minor
"@checkstack/auth-backend": minor
"@checkstack/common": minor
---

`checkstack-dev --as <admin|editor|viewer|guest>` runs the dev instance as a persona. `admin` stays the default (every access rule). `editor` and `viewer` are real seeded users (role, team, team grants) authorized by the production auth path, and `guest` is the anonymous caller, so a plugin is exercised the way a team-scoped or read-only user would see it. A dev-only badge in the frontend switches persona without a restart.

The dev server also gets an embedded Postgres fallback: with no `--db-url` / `DATABASE_URL` and nothing on `localhost:5432` it starts Postgres 16 in `./.checkstack/dev-db` and prints the location; a configured but unreachable database is an error. New flags `--embedded-db` and `--db-dir`. The dev server now always co-loads the auth and notification plugins, resolves co-loaded plugins' own dependencies, and runs their migrations on a fresh database.
