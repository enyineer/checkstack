import {
  configSaveErrors,
  type FieldErrorMap,
  type JsonSchema,
} from "@checkstack/ui";

/** A provider as `listProviders` returns it (the fields the editor reads). */
export interface EditableProvider {
  id: string;
  type: string;
  target: string;
  pathPattern: string;
  baseUrl: string | null;
  hasAuthToken: boolean;
  syncInterval: number;
  deletionPolicy: string;
  /** The provider's type-specific config (allow-list, team defaults). */
  config?: Record<string, unknown>;
}

/**
 * The config form value an opening editor starts from (a new provider starts
 * empty; the form fills in its schema defaults). The type-specific config
 * (for example a Backstage allow-list) is merged in, so editing a provider
 * shows every field its type declares.
 */
export function providerInitialConfig({
  provider,
}: {
  provider?: EditableProvider;
}): Record<string, unknown> {
  if (!provider) return {};
  return {
    ...provider.config,
    target: provider.target,
    pathPattern: provider.pathPattern,
    syncInterval: provider.syncInterval,
    deletionPolicy: provider.deletionPolicy,
    ...(provider.baseUrl ? { baseUrl: provider.baseUrl } : {}),
  };
}

/** Secret fields whose stored value a blank input keeps (edit mode only). */
export function providerKeptSecrets({ provider }: { provider?: EditableProvider }): string[] {
  return provider?.hasAuthToken ? ["authToken"] : [];
}

/** Check the form before it is sent (see `prepareConfigSubmit`). */
export { prepareConfigSubmit as prepareProviderConfig } from "@checkstack/ui";

/**
 * Map a rejected save onto the form: field issues inline, anything else (an
 * unknown type, a network error) as the form-level message.
 */
export function providerSaveErrors({
  schema,
  error,
}: {
  schema: JsonSchema;
  error: unknown;
}): { fieldErrors: FieldErrorMap; message: string | undefined } {
  return configSaveErrors({ schema, error, fallback: "Saving the provider failed." });
}
