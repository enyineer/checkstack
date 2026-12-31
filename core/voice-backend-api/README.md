# Voice Backend API

The backend contract of the Voice plugin: what OTHER plugins'
backends import to work with it. It holds extension points, hooks, contributor
interfaces and constants, and no implementation.

## Why a separate package

A plugin's `*-backend` never depends on another plugin's `*-backend`. When a
plugin needs to contribute to Voice (or react to its hooks), it
depends on `@checkstack/voice-backend-api` instead. That keeps
backends independent leaves: they load in any order and one can be replaced
without touching the others.

## Structure

- `src/index.ts` - the extension point, the contributor interface and the hooks

## Rules

- Depend only on `@checkstack/backend-api`, `@checkstack/common`, this plugin's
  `@checkstack/voice-common` and `zod`. Never on a `*-backend` or `*-frontend`
  package: `checkstack-scripts doctor` fails when you do.
- Never move implementation code here. If a type needs a service class, declare
  an interface in this package and let `@checkstack/voice-backend` implement it.

## Usage

```ts
import { ttsEngineExtensionPoint } from "@checkstack/voice-backend-api";

// in registerInit({ init: async () => { ... } })
env.getExtensionPoint(ttsEngineExtensionPoint).register(myEngine);
```

`myEngine` is a `TtsEngine`. [Speech providers](https://enyineer.github.io/checkstack/developer-guide/backend/speech-providers/)
walks through one, and
[every extension point of this package](https://enyineer.github.io/checkstack/developer-guide/reference/extension-catalog/voice-backend-api/)
is in the catalog.
