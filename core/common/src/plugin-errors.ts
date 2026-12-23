import { APP_DOC_SLUGS, docsPath } from "./docs-links";
import { PLUGIN_ERROR_CODES, type PluginErrorCode } from "./plugin-error-codes";

export { PLUGIN_ERROR_CODES, type PluginErrorCode } from "./plugin-error-codes";

/** The page that explains every code, one section per code. */
export const PLUGIN_ERRORS_DOC_PATH = docsPath({ slug: APP_DOC_SLUGS.bootRules });

const BRAND = Symbol.for("checkstack.PluginRuleError");

/**
 * A rule of the plugin contract was broken: while a plugin was declared,
 * registered, loaded, installed or upgraded.
 *
 * `code` is stable (it is what people search for) and documented on the boot
 * rules page. The code is part of `message`, so it survives every log line and
 * every wrapper that only copies the text.
 */
export class PluginRuleError extends Error {
  readonly [BRAND] = true as const;
  readonly code: PluginErrorCode;

  constructor({
    code,
    message,
    cause,
  }: {
    code: PluginErrorCode;
    message: string;
    cause?: unknown;
  }) {
    // An error that repeats a coded message keeps that one code.
    super(
      message.includes(`[${code}]`) ? message : `${message} [${code}]`,
      cause === undefined ? undefined : { cause },
    );
    this.name = "PluginRuleError";
    this.code = code;
  }
}

/** Build a {@link PluginRuleError}: `throw pluginError({ code, message })`. */
export function pluginError(args: {
  code: PluginErrorCode;
  message: string;
  cause?: unknown;
}): PluginRuleError {
  return new PluginRuleError(args);
}

/**
 * The code of an error, or of the first cause that carries one. Works for an
 * error thrown by another copy of this package.
 */
export function pluginErrorCodeOf(error: unknown): PluginErrorCode | undefined {
  let current = error;
  for (let depth = 0; depth < 10; depth++) {
    if (typeof current !== "object" || current === null) return undefined;
    const record = current as { [BRAND]?: unknown; code?: unknown; cause?: unknown };
    if (
      record[BRAND] === true &&
      typeof record.code === "string" &&
      (PLUGIN_ERROR_CODES as readonly string[]).includes(record.code)
    ) {
      return record.code as PluginErrorCode;
    }
    current = record.cause;
  }
  return undefined;
}

/** The documentation anchor of a code (in-app docs and docs site alike). */
export function pluginErrorDocPath({ code }: { code: PluginErrorCode }): string {
  return `${PLUGIN_ERRORS_DOC_PATH}#${code.toLowerCase()}`;
}
