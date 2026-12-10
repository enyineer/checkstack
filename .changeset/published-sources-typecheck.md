---
"@checkstack/backend-api": patch
"@checkstack/backend": patch
"@checkstack/test-utils-backend": patch
"@checkstack/scripts": patch
"create-checkstack-plugin": patch
"@checkstack/healthcheck-postgres-backend": patch
"@checkstack/healthcheck-ssh-backend": patch
"@checkstack/notification-smtp-backend": patch
"@checkstack/tsconfig": patch
---

A plugin installed from npm typechecks the `@checkstack/*` sources it depends on. The `@types/*` packages those sources import (`pg`, `semver`, `sanitize-html`, `tdigest`, `handlebars`, `inquirer`, `ssh2`, `nodemailer`) are now dependencies instead of devDependencies, and `@checkstack/tsconfig` ships the `vite-env.d.ts` its frontend config references.
