/**
 * Custom ESLint rule: no-cross-domain-frontend-imports
 *
 * A DOMAIN plugin's `*-frontend` must not import ANOTHER domain plugin's
 * `*-frontend`. What two domain plugins share lives in a `*-common` (a slot
 * definition, a pure helper, a hook over the plugin's own contract) or on a
 * platform frontend. Implementation: `./cross-domain-imports.mjs`.
 */

import { createCrossDomainImportsRule } from "./cross-domain-imports.mjs";

export const noCrossDomainFrontendImports = createCrossDomainImportsRule({
  flavour: "frontend",
  description:
    "A domain plugin's *-frontend must not import another domain plugin's *-frontend",
  advice:
    'Move what you need into "{{imported}}-common" (a slot definition, a pure helper, a hook over its contract), or have that plugin fill a slot this one renders.',
});
