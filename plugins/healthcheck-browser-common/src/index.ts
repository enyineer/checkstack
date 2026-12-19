// Plugin metadata
export { pluginMetadata } from "./plugin-metadata";

// Locators
export {
  LOCATOR_STRATEGIES,
  LOCATOR_STRATEGY_PRIORITY,
  describeLocator,
  describeTarget,
  locatorKey,
  locatorSchema,
  locatorStrategies,
  primaryLocator,
  targetSchema,
  type Locator,
  type LocatorStrategy,
  type Target,
} from "./locator";

// Step model
export {
  ALL_MATCHERS,
  BROWSER_STEPS_KIND_ID,
  browserStepsKind,
  BROWSER_STEPS_VERSION,
  BROWSER_STEP_TYPES,
  ELEMENT_MATCHERS,
  EXTRACT_SOURCES,
  MATCHER_EXPECTS,
  PAGE_MATCHERS,
  ENV_REFERENCE_REGEX,
  SECRET_REFERENCE_REGEX,
  STEP_ID_REGEX,
  STEP_REFERENCE_REGEX,
  browserStepSchema,
  browserStepsConfigSchema,
  browserStepsJsonSchema,
  browserStepsSchema,
  checkStepSchema,
  clickStepSchema,
  containsSecretReference,
  envReferencesIn,
  dblclickStepSchema,
  expectedValueSchema,
  extractStepSchema,
  fillStepSchema,
  gotoStepSchema,
  hoverStepSchema,
  isPageMatcher,
  pressStepSchema,
  regexValueSchema,
  screenshotStepSchema,
  scriptStepSchema,
  selectStepSchema,
  setCheckedStepSchema,
  stepOutputs,
  validateStepReferences,
  waitForStepSchema,
  type BrowserStep,
  type BrowserStepType,
  type BrowserStepsConfig,
  type ElementMatcher,
  type ExpectedValue,
  type Matcher,
  type PageMatcher,
  type RegexValue,
  type StepIssue,
  type StepOfType,
} from "./steps";
export { generateStepId, slugify } from "./step-ids";

// Device presets
export {
  DEVICE_PRESET_IDS,
  DEVICE_VIEWPORTS,
  viewportOfDevice,
  type DevicePresetId,
  type DeviceViewport,
} from "./devices";

// Human sentences
export { describeStep, stepLabel } from "./sentence";

// Secrets heuristics
export {
  detectSensitiveFill,
  looksLikePasswordField,
  looksLikeToken,
  type SensitiveReason,
} from "./secret-detection";

// Chrome DevTools Recorder
export {
  importChromeRecording,
  type ImportStats,
  type NeedsSecret,
  type RecorderImportResult,
  type SuggestedAssertion,
} from "./recorder-import";
export {
  exportChromeRecording,
  type ChromeRecording,
  type ExportResult,
} from "./recorder-export";
export type { ImportWarning, RecorderViewport } from "./recorder-types";

// Playwright expect syntax
export {
  MAX_EXPECT_TEXT_LENGTH,
  tokenizeExpect,
  type SourcePosition,
  type Token,
} from "./expect-tokenizer";
export {
  applyExpectText,
  checkStepFromExpectText,
  parseExpect,
  printCheckStep,
  printExpect,
  printLocator,
  type CheckStep,
  type ExpectCheck,
  type ExpectSyntaxError,
  type ParseExpectResult,
  type PrintExpectResult,
} from "./expect-syntax";
