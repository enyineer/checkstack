/**
 * `@checkstack/ui/type-definitions`: TypeScript declarations from a JSON Schema,
 * for a script editor's completions. Its own entry, so code that only builds the
 * text does not load the editor.
 */
export { jsonSchemaToTypeScript } from "./components/CodeEditor/generateTypeDefinitions";
