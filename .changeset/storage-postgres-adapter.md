---
"@checkstack/storage-postgres-backend": minor
---

New storage adapter: Postgres. Keeps SMALL files as `bytea` rows in its own table, with a hard 25 MB cap per object (checked before a single byte is read). It declares only the small size class, so a large-class namespace can never resolve to it. It is the default for small files, so a fresh install needs no setup.
