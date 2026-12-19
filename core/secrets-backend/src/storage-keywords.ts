import {
  resolveText,
  type SettingsKeywordContribution,
} from "@checkstack/common";
import { secretsSettingsPage } from "@checkstack/secrets-common";
import type { SecretBackend } from "@checkstack/secrets-backend-api";

/** The Settings > Secrets section that picks where secret values are kept. */
export const SECRET_STORAGE_SECTION_ID = "storage";

/**
 * PURE: search keywords for the secret storage section, one set per
 * registered backend: its id ("vault") and its label ("HashiCorp Vault").
 * A backend plugin added later is found by its own name with no change here.
 */
export function secretStorageKeywords({
  backends,
}: {
  backends: readonly Pick<SecretBackend, "id" | "label">[];
}): SettingsKeywordContribution[] {
  if (backends.length === 0) return [];
  return [
    {
      pageId: secretsSettingsPage.id,
      sectionId: SECRET_STORAGE_SECTION_ID,
      keywords: backends.flatMap((backend) => [
        backend.id,
        resolveText(backend.label),
      ]),
    },
  ];
}
