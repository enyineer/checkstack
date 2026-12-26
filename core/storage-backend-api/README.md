# Storage Backend API

The backend contract of the Storage plugin: what OTHER plugins'
backends import to work with it. It holds extension points, hooks, contributor
interfaces and constants, and no implementation.

## Why a separate package

A plugin's `*-backend` never depends on another plugin's `*-backend`. When a
plugin needs to contribute to Storage (or react to its hooks), it
depends on `@checkstack/storage-backend-api` instead. That keeps
backends independent leaves: they load in any order and one can be replaced
without touching the others.

## Structure

- `src/index.ts` - the extension point, the contributor interface and the hooks

## Rules

- Depend only on `@checkstack/backend-api`, `@checkstack/common`, this plugin's
  `@checkstack/storage-common` and `zod`. Never on a `*-backend` or `*-frontend`
  package: `checkstack-scripts doctor` fails when you do.
- Never move implementation code here. If a type needs a service class, declare
  an interface in this package and let `@checkstack/storage-backend` implement it.

## Usage

```ts
import { storageServiceRef } from "@checkstack/storage-backend-api";

env.registerInit({
  deps: { storage: storageServiceRef },
  init: async ({ storage }) => {
    storage.registerNamespace({
      id: "my-plugin-reports",
      label: "Reports",
      sizeClass: "small",
      description: "Generated reports.",
      listReferenced: async () => referencedHashes(),
    });
  },
});
```
