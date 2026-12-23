import { type PluginErrorCode } from "@checkstack/common";
import { PluginRuleError } from "@checkstack/common/host";

/**
 * What went wrong with an install, by who can do something about it. The router
 * maps it to the closest HTTP status.
 */
export type PluginInstallErrorKind =
  | "NOT_FOUND" // resource doesn't exist (npm 404, github tag not found, …)
  | "BAD_REQUEST" // malformed input the user gave us
  | "UNAUTHORIZED" // auth required (private repo, no token, …)
  | "FORBIDDEN" // auth provided but rejected by the source
  | "PAYLOAD_TOO_LARGE" // tarball over the size cap
  | "BAD_GATEWAY" // upstream registry/github responded with a 5xx
  | "VALIDATION_FAILED" // metadata schema rejected the package.json
  | "INTEGRITY_FAILED" // the bytes are not the ones that were published
  | "COMPATIBILITY_FAILED" // dep ranges don't satisfy the platform
  | "CONFLICT" // another install is running
  | "NOT_IMPLEMENTED"; // an installer that cannot serve the request yet

/** The documented rule behind each kind, unless the error names a closer one. */
const DEFAULT_CODE: Readonly<Record<PluginInstallErrorKind, PluginErrorCode>> = {
  NOT_FOUND: "CSP701",
  BAD_REQUEST: "CSP701",
  UNAUTHORIZED: "CSP703",
  FORBIDDEN: "CSP703",
  PAYLOAD_TOO_LARGE: "CSP704",
  BAD_GATEWAY: "CSP702",
  VALIDATION_FAILED: "CSP705",
  INTEGRITY_FAILED: "CSP706",
  COMPATIBILITY_FAILED: "CSP709",
  CONFLICT: "CSP717",
  NOT_IMPLEMENTED: "CSP701",
};

/**
 * An install, upgrade or uninstall that failed for a reason the administrator
 * can act on (bad package name, network 404, missing token, a plugin that does
 * not start). The router turns it into a proper HTTP status with the message.
 *
 * Throw a plain `Error` for a genuine bug: those become 500s and stay loud.
 */
export class PluginInstallError extends PluginRuleError {
  constructor(
    public readonly kind: PluginInstallErrorKind,
    message: string,
    public readonly details?: Record<string, unknown>,
    options: { code?: PluginErrorCode; cause?: unknown } = {},
  ) {
    super({
      code: options.code ?? DEFAULT_CODE[kind],
      message,
      cause: options.cause,
    });
    this.name = "PluginInstallError";
  }
}

export function isPluginInstallError(
  value: unknown,
): value is PluginInstallError {
  return value instanceof PluginInstallError;
}
