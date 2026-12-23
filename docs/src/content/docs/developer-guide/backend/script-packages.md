---
title: "Script packages"
description: "Run user scripts from your plugin with the npm packages an administrator allowed: resolve the package root and pass it to the runner."
---

An administrator can allow npm packages that scripts import. A plugin that runs scripts asks the platform where these packages are installed and passes the answer to the script runner.

## Run a script with the packages

A plugin that runs scripts depends on `scriptPackageRootRef`. The same service answers on a core instance and on a satellite.

```ts
import { scriptPackageRootRef } from "@checkstack/script-packages-backend-api";

env.registerInit({
  deps: { packages: scriptPackageRootRef },
  init: async ({ packages }) => {
    const packageRoot = await packages.resolve({ set: "configured" });
    if (packageRoot.mode === "notReady") throw new Error(packageRoot.reason);
    const resolutionRoot = packageRoot.mode === "ready" ? packageRoot.root : undefined;
    // Pass `resolutionRoot` to the script runner.
  },
});
```

| `set` | Answer | Use it for |
|---|---|---|
| `"configured"` | `notReady` until this host has the set an admin configured. | Work that must not run with an older package version (the `run_script` action). |
| `"installed"` | The set this host has now, also while a newer one is being installed. Never `notReady`. | Recurring work that should not pause for an update (the inline-script collector). |

`none` means there are no packages: run the script without a resolution root.

```ts
import { defaultEsmScriptRunner } from "@checkstack/backend-api/sandbox";

await defaultEsmScriptRunner.run({
  script,
  context,
  timeoutMs,
  resolutionRoot, // imports resolve against its node_modules
});
```

A missing package fails the import. The runner never downloads one.

## Test it

Provide a fake for the service in `createTestPlugin`:

```ts
import { createTestPlugin, provideService } from "@checkstack/test-utils-backend";
import { scriptPackageRootRef } from "@checkstack/script-packages-backend-api";

const t = createTestPlugin({
  plugin,
  services: [provideService(scriptPackageRootRef, { resolve: async () => ({ mode: "none" }) })],
});
```

## Inside the platform

To change how packages are installed and distributed, read [Script packages internals](/checkstack/developer-guide/internals/script-packages/).
