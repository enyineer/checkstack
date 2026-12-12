import type { BackendConfigDto, SecretsBackendInfo } from "@checkstack/secrets-common";

/** The backend the card edits and the form value it starts from. */
export function backendEditorSeed({
  config,
  backendId,
}: {
  config: BackendConfigDto | undefined;
  backendId: string;
}): {
  backend: SecretsBackendInfo | undefined;
  values: Record<string, unknown>;
  keepExistingSecretFields: string[];
} {
  const backend = config?.backends.find((entry) => entry.id === backendId);
  const stored = config?.configs?.[backendId];
  return {
    backend,
    values: stored ? { ...stored.values } : {},
    keepExistingSecretFields: stored ? [...stored.storedSecretFields] : [],
  };
}

/**
 * Whether saving needs the form: a configurable backend that is new, or whose
 * form was edited. Switching back to an already-configured backend without
 * touching its form sends no config (the stored one stays).
 */
export function shouldSendConfig({
  backend,
  configured,
  dirty,
}: {
  backend: SecretsBackendInfo | undefined;
  configured: boolean;
  dirty: boolean;
}): boolean {
  if (!backend?.configSchema) return false;
  return dirty || !configured;
}
