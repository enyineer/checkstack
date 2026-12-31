---
"@checkstack/healthcheck-mysql-backend": minor
---

MySQL checks without SSL keep signing in to MySQL 8 after the driver update. A new option, "Allow password sign-in without SSL", is on by default; turn it off if your database only accepts SSL.
