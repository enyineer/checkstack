// Main components
export { DynamicForm } from "./DynamicForm";
// Ajv loads lazily; forms prime it on mount. Exposed so logic tests that call
// `prepareConfigSubmit` synchronously can await it first; `useAjvReady` is for
// components that derive validation problems during render.
export { loadAjv, useAjvReady } from "./ajv-loader";
export { applySchemaDefaults } from "./utils";
export { SchemaForm, type SchemaFormProps } from "./SchemaForm";
export {
  FormHostProvider,
  useFormHost,
  useFormOptionsResolvers,
  type FormHostValue,
  type FormHostItem,
  type FormHostItemTest,
  type FormHostTestPatch,
} from "./FormHost";
export {
  mergeOptionPages,
  normalizeOptionsResult,
  searchesOnServer,
  waitForResolver,
} from "./optionsResolvers.logic";
export { describeFormPart, type FormPart } from "./formLayout.logic";
export {
  validateAgainstJsonSchema,
  validateWithZod,
  visibleProblems,
  type FieldProblem,
  type FieldProblemKind,
} from "./schemaValidation.logic";

// Sub-components for advanced usage
export { MultiTypeEditorField } from "./MultiTypeEditorField";
export { KeyValueEditor, type KeyValuePair } from "./KeyValueEditor";
export {
  SecretEnvEditor,
  type SecretEnvEditorProps,
} from "./SecretEnvEditor";

// Types for external consumers
export type {
  JsonSchema,
  JsonSchemaProperty,
  DynamicFormProps,
  OptionsRequest,
  OptionsResolver,
  OptionsResult,
  ResolverOption,
  EditorType,
  ShellEnvVar,
  EditorStarterTemplates,
  ScriptTestRenderer,
} from "./types";

// Utility functions
export { fieldLabel, humanizeKey } from "./utils";
export {
  serializeFormData,
  parseFormData,
  detectEditorType,
  EDITOR_TYPE_LABELS,
  findSecretEnvSibling,
} from "./utils";

// Validation logic (pure, DOM-free) for inline field errors and the
// keep-existing-secret rule. Consumers map server zod issues to fields and
// strip blank keep-existing secrets before submit.
export {
  deriveClientFieldErrors,
  deriveServerFieldErrors,
  parseServerValidationData,
  omitKeepExistingSecrets,
  listSecretFieldKeys,
  serverValidationDataSchema,
  type FieldErrorMap,
  type ServerValidationData,
} from "./validation.logic";
export { prepareConfigSubmit, configSaveErrors } from "./configSubmit.logic";
