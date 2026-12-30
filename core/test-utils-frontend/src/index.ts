/**
 * @checkstack/test-utils-frontend
 *
 * Centralized testing utilities for frontend packages in Checkstack.
 * Provides Happy DOM and Testing Library integration for Bun tests.
 *
 * ## Quick Setup (Unit Tests)
 *
 * 1. Add as devDependency:
 *    ```json
 *    "devDependencies": {
 *      "@checkstack/test-utils-frontend": "workspace:*"
 *    }
 *    ```
 *
 * 2. Create bunfig.toml next to the folder `bun test` runs in. The preload also
 *    unmounts what each test rendered; importing the setup in a test file does
 *    that for the first file of the run only.
 *    ```toml
 *    [test]
 *    preload = ["@checkstack/test-utils-frontend/setup"]
 *    ```
 *
 * 3. Write tests using @testing-library/react
 *
 * ## E2E Testing with Playwright
 *
 * Import from "@checkstack/test-utils-frontend/playwright":
 *    ```typescript
 *    import { createPlaywrightConfig, test, expect } from "@checkstack/test-utils-frontend/playwright";
 *    ```
 */

// Re-export testing library for convenience
export {
  render,
  screen,
  cleanup,
  fireEvent,
  renderHook,
  act,
  waitFor,
} from "@testing-library/react";

// Rule-driven fakes of the access API and plugin clients for gating tests.
export {
  createGateHarness,
  type ClientDefinitionLike,
  type GateHarness,
  type RecordedCall,
} from "./gate-harness";

// The top bar's environment and time range, for pages that read them.
export { TestGlobalScope } from "./test-global-scope";

// Mount a plugin's page or extension as a persona, over the real query layer.
export {
  provideApi,
  renderPlugin,
  type ApiOverride,
  type RenderPluginOptions,
  type RenderPluginResult,
} from "./render-plugin";
export {
  adminPersona,
  createPersonaAccessApi,
  guestPersona,
  teamPersona,
  userPersona,
  type Persona,
} from "./persona";
// Which dev persona may open which page, evaluated without a browser.
export {
  buildGateMatrix,
  diffGateMatrix,
  expectGateMatrix,
  type BuildGateMatrixOptions,
  type GateMatrix,
  type GateMatrixAudience,
  type GateMatrixExpectation,
  type GateMatrixRow,
} from "./gate-matrix";
export {
  createMockRpcApi,
  mockApi,
  type MockApi,
  type RecordedRpcCall,
} from "./mock-rpc-api";

// Type into a controlled text field so React sees it.
export { typeInto } from "./type-into";

export { TestQueryProvider } from "./query-provider";

export {
  registerTestDisplayNames,
  type TestDisplayNames,
} from "./test-display-names";

export {
  assertNoDefinitionIdLeak,
  renderProblemEvidence,
  type ProblemEvidenceRendererLike,
} from "./problem-evidence";

// The behavioral contract every disclosure (fold, "more options") must satisfy.
export {
  disclosureContract,
  type DisclosureContractOptions,
} from "./disclosure-contract";

// "No two controls offer the same action inside one landmark" (names + hrefs).
export {
  expectNoDuplicateActions,
  findDuplicateActions,
  type DuplicateAction,
} from "./duplicate-actions";

// Which settings of a config schema have no input in the form.
export { unsupportedFormFields } from "./unsupported-form-fields";
