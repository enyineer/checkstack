/**
 * Checkstack ESLint Plugin
 *
 * Custom ESLint rules for the Checkstack monorepo.
 */

import { noCrossDomainBackendImports } from "./no-cross-domain-backend-imports.mjs";
import { noCrossDomainFrontendImports } from "./no-cross-domain-frontend-imports.mjs";
import { noDirectRpcInComponents } from "./no-direct-rpc-in-components.mjs";
import { noMutationInDeps } from "./no-mutation-in-deps.mjs";
import { enforceArchitectureDeps } from "./enforce-architecture-deps.mjs";
import { noExtraneousRuntimeDeps } from "./no-extraneous-runtime-deps.mjs";
import enforcePackageMetadata from "./enforce-package-metadata.mjs";
import { noEslintDisableAny } from "./no-eslint-disable-any.mjs";
import { noUnmanagedEntityState } from "./no-unmanaged-entity-state.mjs";
import { noPodLocalEntityState } from "./no-pod-local-entity-state.mjs";
import { noUnguardedAnimation } from "./no-unguarded-animation.mjs";
import { preferGatedMutation } from "./prefer-gated-mutation.mjs";
import { noDirectRoleMembershipWrites } from "./no-direct-role-membership-writes.mjs";
import { noDirectSystemStatusRead } from "./no-direct-system-status-read.mjs";
import { noDirectHealthRunInsert } from "./no-direct-health-run-insert.mjs";
import { noStateSeedInEffect } from "./no-state-seed-in-effect.mjs";
import { noRawIdDisplay } from "./no-raw-id-display.mjs";
import { noIdAsName } from "./no-id-as-name.mjs";
import { noIdInMessage } from "./no-id-in-message.mjs";
import { noSharedProcessTestPollution } from "./no-shared-process-test-pollution.mjs";
// Published rule (also consumed by third-party plugins via
// `@checkstack/eslint-plugin`); registered here so the monorepo keeps ONE
// `checkstack/` rule namespace.
import { porcelainVisualRules } from "@checkstack/eslint-plugin/rules/porcelain-visual-rules";

export default {
  rules: {
    "no-cross-domain-backend-imports": noCrossDomainBackendImports,
    "no-cross-domain-frontend-imports": noCrossDomainFrontendImports,
    "no-direct-rpc-in-components": noDirectRpcInComponents,
    "no-mutation-in-deps": noMutationInDeps,
    "enforce-architecture-deps": enforceArchitectureDeps,
    "no-extraneous-runtime-deps": noExtraneousRuntimeDeps,
    "enforce-package-metadata": enforcePackageMetadata,
    "no-eslint-disable-any": noEslintDisableAny,
    "no-unmanaged-entity-state": noUnmanagedEntityState,
    "no-pod-local-entity-state": noPodLocalEntityState,
    "no-unguarded-animation": noUnguardedAnimation,
    "prefer-gated-mutation": preferGatedMutation,
    "no-direct-role-membership-writes": noDirectRoleMembershipWrites,
    "no-direct-system-status-read": noDirectSystemStatusRead,
    "no-direct-health-run-insert": noDirectHealthRunInsert,
    "no-state-seed-in-effect": noStateSeedInEffect,
    "no-shared-process-test-pollution": noSharedProcessTestPollution,
    "no-raw-id-display": noRawIdDisplay,
    "no-id-as-name": noIdAsName,
    "no-id-in-message": noIdInMessage,
    "porcelain-visual-rules": porcelainVisualRules,
  },
};
