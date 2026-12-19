import type { ShellEnvVar } from "@checkstack/ai-common";
import type { Text } from "@checkstack/common";

/**
 * One place a script lives (a health-check collector, an automation action, a
 * third party's own runner). The owning plugin contributes it through
 * `aiScriptContextExtensionPoint`; the model names the context before it asks
 * for SDK symbols or runs a draft.
 */
export interface ScriptContextDefinition {
  /**
   * The context id the model passes (`healthcheck-script`). Shipped ids are
   * stable because conversations echo them.
   */
  id: string;
  label: Text;
  /** Editor language for this context. */
  language: "typescript" | "shell";
  /** SDK module the script imports from (TypeScript contexts only). */
  sdkModule?: string;
  /** The define-helper name (TypeScript contexts only). */
  helper?: string;
  /** Whether managed npm packages are importable. */
  allowsManagedPackages: boolean;
  /** The reserved `CHECKSTACK_*` env vars the runner injects (shell contexts). */
  shellEnv?: readonly ShellEnvVar[];
  /** A minimal runnable starter the model can adapt. */
  starterExample: string;
}

/** Result of resolving a context's SDK symbols / declarations. */
export interface ResolvedScriptContext {
  context: string;
  language: "typescript" | "shell";
  sdkModule?: string;
  helper?: string;
  declarations: string;
  shellEnv?: readonly ShellEnvVar[];
  starterExample: string;
  allowsManagedPackages: boolean;
}

/** Thrown for a missing `declare module` block or an unusable definition. */
export class ScriptContextExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScriptContextExtractionError";
  }
}

/**
 * Extract the `declare module "<moduleName>" { ... }` block from the bundle
 * text by brace matching. Pure: no compiler, no I/O. Returns the full block
 * (including the `declare module` header and the matching closing brace).
 */
export function extractDeclareModuleBlock({
  bundle,
  moduleName,
}: {
  bundle: string;
  moduleName: string;
}): string {
  const header = `declare module "${moduleName}"`;
  const headerIndex = bundle.indexOf(header);
  if (headerIndex === -1) {
    throw new ScriptContextExtractionError(
      String.raw`SDK editor bundle has no "declare module \"${moduleName}\"" block.`,
    );
  }
  const openBrace = bundle.indexOf("{", headerIndex);
  if (openBrace === -1) {
    throw new ScriptContextExtractionError(
      String.raw`Malformed "declare module \"${moduleName}\"" block: no opening brace.`,
    );
  }
  let depth = 0;
  for (let i = openBrace; i < bundle.length; i++) {
    const ch = bundle[i];
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return bundle.slice(headerIndex, i + 1);
      }
    }
  }
  throw new ScriptContextExtractionError(
    String.raw`Malformed "declare module \"${moduleName}\"" block: unbalanced braces.`,
  );
}

/** Render the shell env table into a readable declarations string. */
export function renderShellEnvDeclarations({
  envVars,
}: {
  envVars: readonly ShellEnvVar[];
}): string {
  return envVars.map((v) => `# ${v.name}\n#   ${v.description}`).join("\n");
}

/**
 * Resolve the SDK symbols / imports / type signatures for a script context by
 * PURE extraction from the generated SDK editor bundle. For TypeScript contexts
 * `declarations` is the matching `declare module` block; for shell contexts it
 * is the rendered `CHECKSTACK_*` env table.
 */
export function resolveScriptContext({
  definition,
  bundle,
}: {
  definition: ScriptContextDefinition;
  bundle: string;
}): ResolvedScriptContext {
  if (definition.language === "shell") {
    const shellEnv = definition.shellEnv ?? [];
    return {
      context: definition.id,
      language: "shell",
      declarations: renderShellEnvDeclarations({ envVars: shellEnv }),
      shellEnv,
      starterExample: definition.starterExample,
      allowsManagedPackages: definition.allowsManagedPackages,
    };
  }
  if (!definition.sdkModule) {
    throw new ScriptContextExtractionError(
      `Context ${definition.id} is TypeScript but has no SDK module configured.`,
    );
  }
  return {
    context: definition.id,
    language: "typescript",
    sdkModule: definition.sdkModule,
    helper: definition.helper,
    declarations: extractDeclareModuleBlock({
      bundle,
      moduleName: definition.sdkModule,
    }),
    starterExample: definition.starterExample,
    allowsManagedPackages: definition.allowsManagedPackages,
  };
}
