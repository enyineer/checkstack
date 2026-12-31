---
"@checkstack/ui": minor
"@checkstack/gitops-frontend": patch
---

Add the connector setup kit to `@checkstack/ui`, so notification channels, sign-in methods, secrets backends and team channels can share one setup page on the editor kit: `splitSchemaSections` / `mergeSectionValue` (a config schema cut into its `x-sections`, generalised from the GitOps provider editor), `SchemaFormSections` / `useSchemaFormSections` (one editor section with a form per schema section, issues mapped to their section), `ConnectorTypePicker` (a keyboard-accessible radiogroup of type cards, or a fixed read-only row), `ConnectionTestPanel` (the Test step with a result that clears on edits), and `ConnectorSetupLayout` / `useConnectorSetup` (Type, schema sections, Test and Status in the standard order).

`@checkstack/gitops-frontend` now uses the shared helpers and drops its private copies.
