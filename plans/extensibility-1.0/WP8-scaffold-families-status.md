# WP8 scaffolder families (H9, H10, guard 7, doctor single-package)

## Closed
- H9: every package template declares zod `^4.2.1` (common, plugin were `^3.23.0`) and every generated manifest carries `checkstack.apiVersion` from `PLUGIN_API_VERSION` (template data `apiVersion`, never a literal). `core/scripts/src/scaffold/template-contract.test.ts` keeps both in step with `@checkstack/common`.
- H10: `--family <id>` in `bun run create` and `create-checkstack-plugin`, driven by ONE registry (`core/scripts/src/scaffold/families.ts`, 13 families). Engine: `scaffold-family.ts` (package.json built from the registry, sources from `templates/families/<id>/<type>`).
- Guard 7: `core/scripts/src/scaffold/scaffold-families.typecheck.test.ts` scaffolds every family plus the single and packages layouts into `core/scripts/.scaffold-fixtures/<id>` (git-ignored, eslint-ignored, no workspace glob) and runs tsgo, `bun run test` per package, doctor (zero findings) and the public-surface import audit (`public-imports.ts`).
- G3: doctor dependency-direction classifies single-package plugins (`@acme/widget/backend|frontend` imports) in `dependency-direction.logic.ts`; `dependencies.ts` feeds it `checkstack.type` and the shipped sources' import specifiers.

## Considered and accepted
- `checkstack.pluginId` is written into the family manifests (the lead's brief), while the plain layouts still leave it to `plugin-pack`. Doctor verifies the two never disagree.
- The `integration-provider` family imports `@checkstack/integration-backend`: that plugin has no `-backend-api` contract package. Recorded in the registry and pinned by `families.test.ts`; revisit when the contract moves.
- `speech-engine` registers a speech-to-text engine that reports itself unavailable until the author passes a recognizer; the text-to-speech engine is complete.
