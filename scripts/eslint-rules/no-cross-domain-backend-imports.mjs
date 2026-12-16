/**
 * Custom ESLint rule: no-cross-domain-backend-imports
 *
 * A DOMAIN plugin's `*-backend` must not import ANOTHER domain plugin's
 * `*-backend`. What two domain plugins share (an extension point, a hook, a
 * contributor interface, an entity kind id) lives in the owner's
 * `*-backend-api` contract package, which any domain backend may import.
 * Implementation: `./cross-domain-imports.mjs`.
 */

import { createCrossDomainImportsRule } from "./cross-domain-imports.mjs";

export const noCrossDomainBackendImports = createCrossDomainImportsRule({
  flavour: "backend",
  description:
    "A domain plugin's *-backend must not import another domain plugin's *-backend",
  advice:
    'Move what you need into "{{imported}}-backend-api" (the owner\'s contract package: extension points, hooks, contributor interfaces, constants) and import that.',
});
