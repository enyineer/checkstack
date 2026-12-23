import type { LegacyApi } from "@checkstack/backend-api";
import { z } from "zod";
import { LEGACY_BACKEND_IDS } from "./backend-config-store";

const VAULT_ID = LEGACY_BACKEND_IDS.vault ?? "secrets-backend-vault.vault";
const oldIdOf = (id: string): string =>
  Object.entries(LEGACY_BACKEND_IDS).find(([, current]) => current === id)?.[0] ?? id;

const configSchema = z
  .object({
    activeBackend: z.string(),
    backends: z.array(z.object({ id: z.string() }).loose()),
    writable: z.boolean(),
    configs: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
  })
  .loose();

/** 0.x calls to the unversioned API path (see `LegacyApi` in backend-api). */
export const legacyApi: LegacyApi = {
  // 0.x knew two backends, \`local\` and \`vault\`, and one \`vault\` config.
  getBackendConfig: async ({ call }) => {
    const current = configSchema.parse(await call({ procedure: "getBackendConfig" }));
    const vault = current.configs?.[VAULT_ID];
    return {
      ...current,
      activeBackend: oldIdOf(current.activeBackend),
      availableBackends: current.backends.map((backend) => oldIdOf(backend.id)),
      ...(vault ? { vault } : {}),
    };
  },
  setBackendConfig: ({ input, call }) => {
    const { activeBackend, vault, config } = z
      .object({
        activeBackend: z.string(),
        vault: z.record(z.string(), z.unknown()).optional(),
        config: z.record(z.string(), z.unknown()).optional(),
      })
      .parse(input);
    const values = config ?? vault;
    return call({
      procedure: "setBackendConfig",
      input: {
        activeBackend: LEGACY_BACKEND_IDS[activeBackend] ?? activeBackend,
        ...(values ? { config: values } : {}),
      },
    });
  },
  testBackend: ({ input, call }) => {
    const { backend } = z.object({ backend: z.string().optional() }).loose().parse(input ?? {});
    return call({
      procedure: "testBackend",
      input:
        backend === undefined ? input : { ...z.record(z.string(), z.unknown()).parse(input), backend: LEGACY_BACKEND_IDS[backend] ?? backend },
    });
  },
};
