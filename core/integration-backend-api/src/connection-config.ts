import { z } from "zod";
import { parseStoredConfig, type Versioned } from "@checkstack/backend-api";

/** A stored or submitted connection config does not match its provider's schema. */
export class ConnectionConfigInvalidError extends Error {
  constructor({ providerId, issues }: { providerId: string; issues: string }) {
    super(`Invalid connection config for provider ${providerId}: ${issues}`);
    this.name = "ConnectionConfigInvalidError";
  }
}

/**
 * Parse a connection config through the provider's versioned schema. Bound
 * violations of a value stored before a limit was tightened are tolerated
 * (`parseStoredConfig`); any other mismatch throws
 * {@link ConnectionConfigInvalidError}. The error names field paths and zod
 * messages only, never the (credential-bearing) values.
 */
export function parseConnectionConfig<TConnection>({
  config,
  raw,
  providerId,
}: {
  config: Versioned<TConnection>;
  raw: unknown;
  providerId: string;
}): TConnection {
  try {
    return parseStoredConfig({ schema: config.schema, data: raw });
  } catch (error) {
    if (error instanceof z.ZodError) {
      const issues = error.issues
        .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
        .join("; ");
      throw new ConnectionConfigInvalidError({ providerId, issues });
    }
    throw error;
  }
}
