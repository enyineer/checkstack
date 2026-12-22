import { z } from "zod";
import { storedSecretFieldsOf } from "./config-secrets";
import type { ConfigService } from "./config-service";
import type { Versioned } from "@checkstack/common";

/** What a settings page may see of a stored config. */
export interface ConfigView {
  /** The config without its secrets; empty when nothing is stored. */
  config: Record<string, unknown>;
  /** The secrets that hold a stored value, as dotted paths. */
  storedSecretFields: string[];
}

/**
 * A stored config for a browser: redacted, plus the list of secrets that are
 * stored (`keepExistingSecretFields` of the form), so a blank secret field says
 * "stored" only when it is true.
 */
export async function readConfigView({
  configService,
  id,
  config,
}: {
  configService: ConfigService;
  id: string;
  config: Versioned<unknown>;
}): Promise<ConfigView> {
  const [redacted, stored] = await Promise.all([
    configService.getRedacted({ id, config }),
    configService.get({ id, config }),
  ]);
  const record = z.record(z.string(), z.unknown()).optional();
  return {
    config: record.parse(redacted ?? undefined) ?? {},
    storedSecretFields: storedSecretFieldsOf({
      schema: config.schema,
      data: record.parse(stored ?? undefined),
    }),
  };
}
