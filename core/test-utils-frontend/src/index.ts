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
 * 2. Create bunfig.toml:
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
  renderHook,
  act,
  waitFor,
} from "@testing-library/react";

// Rule-driven fakes of the access API and plugin clients for gating tests.
export {
  createGateHarness,
  type ClientDefinitionLike,
  type GateHarness,
  type ProcedureLike,
  type RecordedCall,
} from "./gate-harness";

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
  audiencePersonas,
  buildGateMatrix,
  diffGateMatrix,
  expectGateMatrix,
  navEntriesOfPersona,
  personasOfRoute,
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

export {
  renderProblemEvidence,
  type ProblemEvidenceRendererLike,
} from "./problem-evidence";
