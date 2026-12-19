import { describe, expect, it } from "bun:test";
import {
  applySettingsKeywords,
  buildSettingsRegistry,
  buildSettingsSearchIndex,
  resolveText,
  searchSettings,
} from "@checkstack/common";
import type { SecretBackend } from "@checkstack/secrets-backend-api";
import { secretsSettingsPage } from "@checkstack/secrets-common";
import { createSecretBackendRegistry } from "./secret-backend-registry";
import { createFakeSecretBackend, TEST_PLUGIN_ID } from "./testing/fake-backend";
import { secretStorageKeywords, SECRET_STORAGE_SECTION_ID } from "./storage-keywords";

const VAULT = { id: "vault", label: "HashiCorp Vault" };

function storageHits({
  backends,
  query,
}: {
  backends: readonly Pick<SecretBackend, "id" | "label">[];
  query: string;
}): string[] {
  const pages = applySettingsKeywords({
    pages: buildSettingsRegistry({ pages: [secretsSettingsPage] }).pages,
    contributions: secretStorageKeywords({ backends }),
  });
  return searchSettings({ index: buildSettingsSearchIndex({ pages }), query })
    .filter((hit) => hit.entry.fieldId === undefined)
    .map((hit) => hit.entry.path);
}

describe("secret storage search keywords", () => {
  it("finds the storage section by 'vault' when the Vault backend is registered", () => {
    expect(storageHits({ backends: [VAULT], query: "vault" })[0]).toBe(
      "/settings/secrets/storage",
    );
    expect(storageHits({ backends: [VAULT], query: "hashicorp" })[0]).toBe(
      "/settings/secrets/storage",
    );
  });

  it("finds the storage section by the id and name of every registered backend", () => {
    const registry = createSecretBackendRegistry();
    registry.register({ backend: createFakeSecretBackend({ localId: "vault", label: VAULT.label, write: false }), owner: { pluginId: TEST_PLUGIN_ID } });
    registry.register({ backend: createFakeSecretBackend({ localId: "acme-kms", label: "Acme KMS", write: false }), owner: { pluginId: TEST_PLUGIN_ID } });
    const backends = registry.list();
    for (const backend of backends) {
      for (const query of [backend.id, resolveText(backend.label)]) {
        expect(storageHits({ backends, query })[0]).toBe("/settings/secrets/storage");
      }
    }
  });

  it("does not match a store that is not registered", () => {
    expect(storageHits({ backends: [], query: "vault" })).toEqual([]);
    expect(secretStorageKeywords({ backends: [] })).toEqual([]);
  });

  it("targets a section the secrets page really has", () => {
    expect(secretsSettingsPage.sections.map((s) => s.id)).toContain(SECRET_STORAGE_SECTION_ID);
  });
});
