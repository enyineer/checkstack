import {
  legacyOutput,
  legacyRename,
  legacyWholeList,
  type LegacyApi,
  type LegacyCall,
} from "@checkstack/backend-api";
import { ORPCError } from "@orpc/server";
import { z } from "zod";

/** The provider types of 0.x and their ids since types come from plugins. */
const PROVIDER_TYPES: Readonly<Record<string, string>> = {
  github: "gitops-github.github",
  gitlab: "gitops-gitlab.gitlab",
};
const oldTypeOf = (type: unknown): unknown =>
  Object.entries(PROVIDER_TYPES).find(([, id]) => id === type)?.[0] ?? type;

const providerInputSchema = z.object({ type: z.string(), config: z.unknown().optional() }).loose();
const providerUpdateSchema = z.object({ id: z.string(), data: z.record(z.string(), z.unknown()) });

/** Secrets were managed here by id; the secrets plugin addresses them by name. */
async function secretNameOf({ id, call }: { id: string; call: LegacyCall }): Promise<string> {
  const secrets = z
    .array(z.object({ id: z.string(), name: z.string() }).loose())
    .parse(await call({ procedure: "secrets.listSecrets" }));
  const secret = secrets.find((candidate) => candidate.id === id);
  if (!secret) throw new ORPCError("NOT_FOUND", { message: "Secret not found" });
  return secret.name;
}

/** 0.x calls to the unversioned API path (see `LegacyApi` in backend-api). */
export const legacyApi: LegacyApi = {
  listProviders: legacyOutput({
    to: "listProviders",
    // `type` keeps the value a 0.x client compares with.
    add: (output) =>
      Array.isArray(output)
        ? output.map((provider: Record<string, unknown>) => ({
            ...provider,
            type: oldTypeOf(provider.type),
          }))
        : output,
  }),
  createProvider: ({ input, call }) => {
    const { type, config, ...fields } = providerInputSchema.parse(input);
    return call({
      procedure: "createProvider",
      input: { type: PROVIDER_TYPES[type] ?? type, config: config ?? fields },
    });
  },
  updateProvider: ({ input, call }) => {
    const old = providerUpdateSchema.safeParse(input);
    return call({
      procedure: "updateProvider",
      input: old.success ? { id: old.data.id, config: old.data.data } : input,
    });
  },
  listProvenance: legacyWholeList({ to: "listProvenance" }),
  listSecrets: legacyRename({ to: "secrets.listSecrets" }),
  createSecret: legacyRename({ to: "secrets.createSecret" }),
  rotateSecret: async ({ input, call }) => {
    const { id, value } = z.object({ id: z.string(), value: z.string() }).parse(input);
    await call({
      procedure: "secrets.setSecret",
      input: { name: await secretNameOf({ id, call }), value },
    });
    return { success: true };
  },
  deleteSecret: async ({ input, call }) => {
    const { id } = z.object({ id: z.string() }).parse(input);
    return call({
      procedure: "secrets.deleteSecret",
      input: { name: await secretNameOf({ id, call }) },
    });
  },
  getSecretUsage: async ({ input, call }) => {
    const { secretName } = z.object({ secretName: z.string() }).parse(input);
    const { references } = z
      .object({ references: z.array(z.object({ kindLabel: z.string(), objectName: z.string() }).loose()) })
      .loose()
      .parse(await call({ procedure: "secrets.getSecretUsage", input: { secretNames: [secretName] } }));
    return references.map(({ kindLabel, objectName }) => ({
      kind: kindLabel,
      entityName: objectName,
      repository: "",
      filePath: "",
    }));
  },
};
