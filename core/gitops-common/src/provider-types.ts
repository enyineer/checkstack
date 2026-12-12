import { z } from "zod";
import {
  defineConfigRegistry,
  defineForm,
  field,
  isSecretClearSentinel,
  type FormDefinition,
} from "@checkstack/common";
import { DELETION_POLICIES } from "./provenance-types";

/**
 * The registry of repository provider types (GitHub, GitLab, ...). Each type
 * contributes its config form through `gitopsProviderTypeExtensionPoint`
 * (gitops-backend); `listProviderTypes` serves the forms as JSON Schema so the
 * editor and agents render and validate the same fields.
 */
export const gitopsProviderTypeRegistry = defineConfigRegistry({
  id: "gitops.providerType",
  label: "Repository provider type",
});

/** Default sync interval of a new provider (5 minutes), in seconds. */
export const DEFAULT_SYNC_INTERVAL_SECONDS = 300;
/** Default glob of the manifest files. */
export const DEFAULT_PATH_PATTERN = ".checkstack/**/*.yaml";

/** Wording one provider type puts on the shared fields. */
export interface ProviderFormWording {
  /** Placeholder of the target field, e.g. "my-org or my-org/my-repo". */
  targetPlaceholder: string;
  /** What a target is for this host. */
  targetDescription: string;
  /** Placeholder of the self-hosted API base URL. */
  baseUrlPlaceholder: string;
  /** Who needs the base URL (e.g. "GitHub Enterprise Server"). */
  baseUrlDescription: string;
  /** Placeholder of the token, e.g. "ghp_...". */
  tokenPlaceholder: string;
  /** What the token must be allowed to read. */
  tokenDescription: string;
}

/**
 * The config form every Git-hosted provider type shares: repository, access
 * and sync settings. A type passes its own wording; a type with a different
 * shape defines its own form with `defineForm`.
 */
export function gitProviderConfigForm(wording: ProviderFormWording) {
  return defineForm(
    z.object({
      target: field
        .text({
          label: "Target",
          description: wording.targetDescription,
          placeholder: wording.targetPlaceholder,
          section: "repository",
        })
        .trim()
        .min(1)
        .max(500),
      pathPattern: field
        .text({
          label: "Path pattern",
          description: "Glob of the manifest files to sync in each repository.",
          placeholder: DEFAULT_PATH_PATTERN,
          section: "repository",
        })
        .trim()
        .min(1)
        .max(1000)
        .default(DEFAULT_PATH_PATTERN),
      authToken: field
        .secret({
          label: "Access token",
          description: wording.tokenDescription,
          placeholder: wording.tokenPlaceholder,
          section: "access",
        })
        .max(4096)
        .optional(),
      syncInterval: field
        .duration({
          label: "Sync every",
          description: "How often Checkstack reads the repository. Sync now runs it at once.",
          storedAs: "s",
          presets: ["1m", "5m", "15m", "1h"],
          min: "1m",
          max: "24h",
          section: "sync",
        })
        .int()
        .default(DEFAULT_SYNC_INTERVAL_SECONDS),
      deletionPolicy: field
        .enum(DELETION_POLICIES, {
          label: "When a file disappears",
          labels: {
            orphan: "Keep the object for review",
            auto: "Delete the object",
          },
          section: "sync",
        })
        .default("orphan"),
      baseUrl: field
        .text({
          label: "API base URL",
          description: `Only for self-hosted instances (${wording.baseUrlDescription}). Leave empty for the public service.`,
          placeholder: wording.baseUrlPlaceholder,
          format: "url",
          section: "repository",
          advanced: true,
        })
        .max(2000)
        .optional(),
    }),
    {
      sections: [
        { id: "repository", title: "Repository" },
        { id: "access", title: "Access" },
        { id: "sync", title: "Sync" },
      ],
      summary: (value) => `Syncs ${value.pathPattern} from ${value.target}`,
    },
  );
}

export const githubProviderForm = gitProviderConfigForm({
  targetPlaceholder: "my-org or my-org/my-repo",
  targetDescription:
    "An organization or user to scan every repository of, or owner/repo for one repository.",
  baseUrlPlaceholder: "https://github.example.com/api/v3",
  baseUrlDescription: "GitHub Enterprise Server",
  tokenPlaceholder: "ghp_...",
  tokenDescription:
    "A token that can read the repositories' contents. Needed for private repositories. Stored encrypted, never shown again.",
});

export const gitlabProviderForm = gitProviderConfigForm({
  targetPlaceholder: "my-group or my-group/my-project",
  targetDescription:
    "A group to scan every project of, or the path of one project (group/sub-group/project).",
  baseUrlPlaceholder: "https://gitlab.example.com/api/v4",
  baseUrlDescription: "self-managed GitLab",
  tokenPlaceholder: "glpat-...",
  tokenDescription:
    "A token with the read_api and read_repository scopes. Needed for private projects. Stored encrypted, never shown again.",
});

/** The fields a stored provider row keeps, parsed from a type's config. */
export const storedProviderConfigSchema = z.object({
  target: z.string(),
  pathPattern: z.string(),
  baseUrl: z.string().optional(),
  authToken: z.string().optional(),
  syncInterval: z.number().int(),
  deletionPolicy: z.enum(DELETION_POLICIES),
});
export type StoredProviderConfig = z.infer<typeof storedProviderConfigSchema>;

/** One provider type as `listProviderTypes` serves it. */
export const providerTypeInfoSchema = z.object({
  id: z.string().max(100).describe("Provider type id, passed as `type` to createProvider."),
  label: z.string().max(200).describe("Name people read, e.g. GitHub."),
  description: z.string().max(2000).optional(),
  configSchema: z
    .record(z.string(), z.unknown())
    .describe("JSON Schema of the provider's config (createProvider / updateProvider `config`)."),
});
export type ProviderTypeInfo = z.infer<typeof providerTypeInfoSchema>;

/** What happens to the stored token on an update. */
export type ProviderTokenChange =
  | { action: "keep" }
  | { action: "clear" }
  | { action: "replace"; token: string };

/**
 * The token half of an update: an omitted or blank token keeps the stored one,
 * the secret field's clear sentinel removes it, anything else replaces it.
 */
export function providerTokenChange({ authToken }: { authToken: unknown }): ProviderTokenChange {
  if (isSecretClearSentinel(authToken)) return { action: "clear" };
  if (typeof authToken !== "string" || authToken.trim() === "") return { action: "keep" };
  return { action: "replace", token: authToken.trim() };
}

/**
 * The result of parsing a provider config: the shared stored fields, the token
 * change for the `authToken` column, and the type-specific extras (plan v2,
 * decision 3). `extra` holds the config keys a type declares beyond the shared
 * shape (for example a Backstage allow-list) so the caller can persist them in
 * the provider's JSON `config` column; `secrets` holds the declared secret
 * fields among them, to be encrypted before they are stored.
 */
export type ProviderConfigParse =
  | {
      ok: true;
      value: StoredProviderConfig;
      token: ProviderTokenChange;
      extra: Record<string, unknown>;
      secrets: Record<string, string>;
    }
  | { ok: false; issues: z.core.$ZodIssue[] };

/**
 * Validate a provider config against its type's form. On update, a token
 * that is omitted (keep) or the clear sentinel is valid whatever the form says.
 *
 * The shared fields (`target`, `pathPattern`, `syncInterval`, `deletionPolicy`,
 * optional `baseUrl` and `authToken`) are returned as `value`; any other field
 * the type's form declares is returned as `extra`. A field named in
 * `secretFields` is returned under `secrets` (an empty string means "clear"),
 * so a secret is encrypted at rest whatever its name.
 */
export function parseProviderConfig({
  form,
  config,
  secretFields = ["authToken"],
}: {
  form: FormDefinition;
  config: Record<string, unknown>;
  secretFields?: readonly string[];
}): ProviderConfigParse {
  const secretSet = new Set(secretFields);
  const token = providerTokenChange({ authToken: config.authToken });
  const { authToken: _ignored, ...rest } = config;
  const { schema } = form;
  const result = schema.safeParse(rest);
  if (!result.success) return { ok: false, issues: result.error.issues };
  const stored = storedProviderConfigSchema.safeParse(result.data);
  if (!stored.success) return { ok: false, issues: stored.error.issues };
  if (token.action === "replace") {
    const tokenSchema: z.ZodType | undefined = schema.shape.authToken;
    const tokenCheck = tokenSchema?.safeParse(token.token);
    if (tokenCheck && !tokenCheck.success) {
      return {
        ok: false,
        issues: tokenCheck.error.issues.map((issue) => ({ ...issue, path: ["authToken", ...issue.path] })),
      };
    }
  }

  const storedKeys = new Set(Object.keys(storedProviderConfigSchema.shape));
  const extra: Record<string, unknown> = {};
  const secrets: Record<string, string> = {};
  for (const [key, value] of Object.entries(result.data)) {
    if (key === "authToken" || storedKeys.has(key)) continue;
    if (secretSet.has(key)) {
      if (isSecretClearSentinel(value)) {
        secrets[key] = "";
      } else if (typeof value === "string" && value.trim() !== "") {
        secrets[key] = value.trim();
      }
      continue;
    }
    extra[key] = value;
  }
  return { ok: true, value: stored.data, token, extra, secrets };
}
