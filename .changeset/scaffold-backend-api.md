---
"@checkstack/scripts": minor
"create-checkstack-plugin": minor
---

Add the backend contract package as a scaffold kind. `bun run create --kind backend-api` scaffolds `<name>-backend-api` (an extension point, a contributor interface and a hook, depending only on `@checkstack/backend-api`, `@checkstack/common` and the plugin's `-common`), and `--with-backend-api` (also a prompt) adds it to a full plugin or a backend; the generated backend then depends on it, lists it in `checkstack.bundle` and registers its extension point from it. `create-checkstack-plugin --with-backend-api` does the same for a standalone workspace (it implies `--packages`) and wires the root tsconfig, changeset and README around it.

`checkstack-scripts doctor` gains the `dependency-direction` check, classified by package suffix and scope so it covers plugins outside the monorepo: a `-backend-api` package depends on no `-backend` or `-frontend`, and a plugin's `-backend` or `-frontend` depends on no other plugin's `-backend` or `-frontend` (first-party platform plugins excepted). It shares one implementation with the monorepo guard (`check:dependency-direction`) and the `no-cross-domain-*-imports` ESLint rules.
