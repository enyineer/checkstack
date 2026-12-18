import { describe, expect, it } from "bun:test";
import { SECRET_CLEAR_SENTINEL, defineForm, getConfigMeta } from "@checkstack/common";
import { z } from "zod";
import {
  DEFAULT_PATH_PATTERN,
  DEFAULT_SYNC_INTERVAL_SECONDS,
  gitProviderConfigForm,
  parseProviderConfig,
  providerTokenChange,
} from "./provider-types";
import { DELETION_POLICIES } from "./provenance-types";

const githubProviderForm = gitProviderConfigForm({
  targetPlaceholder: "my-org or my-org/my-repo",
  targetDescription: "An organization or user, or owner/repo.",
  baseUrlPlaceholder: "https://github.example.com/api/v3",
  baseUrlDescription: "GitHub Enterprise Server",
  tokenPlaceholder: "ghp_...",
  tokenDescription: "A token that can read the repositories' contents.",
});
const gitlabProviderForm = gitProviderConfigForm({
  targetPlaceholder: "my-group",
  targetDescription: "A group or a project path.",
  baseUrlPlaceholder: "https://gitlab.example.com/api/v4",
  baseUrlDescription: "self-managed GitLab",
  tokenPlaceholder: "glpat-...",
  tokenDescription: "A token with the read_api scope.",
});

describe("provider config forms", () => {
  it("label every field, put the interval on a duration in seconds and the token on a secret", () => {
    const json = githubProviderForm.toJsonSchema() as {
      properties: Record<string, Record<string, unknown>>;
      "x-sections": unknown[];
    };
    for (const [key, property] of Object.entries(json.properties)) {
      expect({ key, title: typeof property.title }).toEqual({ key, title: "string" });
    }
    expect(json.properties.syncInterval?.["x-duration"]).toMatchObject({ storedAs: "s" });
    expect(json.properties.authToken?.["x-secret"]).toBe(true);
    expect(json.properties.baseUrl?.["x-advanced"]).toBe(true);
    expect(json.properties.deletionPolicy?.["x-enum-labels"]).toBeDefined();
    expect(json["x-sections"]).toHaveLength(3);
  });

  it("speak each host's language", () => {
    const placeholder = (form: typeof githubProviderForm) =>
      getConfigMeta(form.schema.shape.baseUrl)?.["x-placeholder"];
    expect(placeholder(githubProviderForm)).toContain("/api/v3");
    expect(placeholder(gitlabProviderForm)).toContain("/api/v4");
  });

  it("fill in the defaults a stored row needs", () => {
    expect(githubProviderForm.schema.parse({ target: "my-org" })).toEqual({
      target: "my-org",
      pathPattern: DEFAULT_PATH_PATTERN,
      syncInterval: DEFAULT_SYNC_INTERVAL_SECONDS,
      deletionPolicy: "orphan",
    });
  });

  it("keep the stored bounds: 1 minute to 24 hours", () => {
    const parse = (syncInterval: number) =>
      githubProviderForm.schema.safeParse({ target: "x", syncInterval }).success;
    expect(parse(60)).toBe(true);
    expect(parse(86_400)).toBe(true);
    expect(parse(59)).toBe(false);
    expect(parse(86_401)).toBe(false);
  });

  it("summarize what is synced", () => {
    const value = githubProviderForm.schema.parse({ target: "acme/infra" });
    expect(githubProviderForm.summary?.(value)).toBe(`Syncs ${DEFAULT_PATH_PATTERN} from acme/infra`);
  });
});

describe("providerTokenChange", () => {
  it("keeps on omitted or blank, clears on the sentinel, replaces otherwise", () => {
    expect(providerTokenChange({ authToken: undefined })).toEqual({ action: "keep" });
    expect(providerTokenChange({ authToken: "  " })).toEqual({ action: "keep" });
    expect(providerTokenChange({ authToken: SECRET_CLEAR_SENTINEL })).toEqual({ action: "clear" });
    expect(providerTokenChange({ authToken: " ghp_1 " })).toEqual({ action: "replace", token: "ghp_1" });
  });
});

describe("parseProviderConfig", () => {
  it("accepts a valid draft", () => {
    const result = parseProviderConfig({
      form: githubProviderForm,
      config: { target: "acme", authToken: "ghp_1", baseUrl: "https://git.example.com/api/v3" },
    });
    expect(result).toMatchObject({
      ok: true,
      value: { target: "acme", baseUrl: "https://git.example.com/api/v3" },
      token: { action: "replace", token: "ghp_1" },
    });
  });

  it("rejects an invalid draft with every issue at once", () => {
    const result = parseProviderConfig({
      form: githubProviderForm,
      config: { target: "", syncInterval: 5, baseUrl: "not a url", deletionPolicy: "never" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.map((issue) => issue.path.join(".")).toSorted()).toEqual([
      "baseUrl",
      "deletionPolicy",
      "syncInterval",
      "target",
    ]);
  });

  it("rejects an over-long token", () => {
    const result = parseProviderConfig({
      form: githubProviderForm,
      config: { target: "acme", authToken: "x".repeat(5000) },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues[0]?.path).toEqual(["authToken"]);
  });

  it("separates type-specific extras and secret fields from the shared shape", () => {
    const form = defineForm(
      z.object({
        target: z.string().min(1),
        pathPattern: z.string().default(".checkstack/**/*.yaml"),
        syncInterval: z.number().int().default(300),
        deletionPolicy: z.enum(DELETION_POLICIES).default("orphan"),
        namespaces: z.array(z.string()).min(1),
        webhookSecret: z.string().optional(),
      }),
      {},
    );
    const result = parseProviderConfig({
      form,
      config: {
        target: "https://backstage.example.com",
        namespaces: ["default"],
        webhookSecret: "s3cr3t",
      },
      secretFields: ["authToken", "webhookSecret"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.extra).toEqual({ namespaces: ["default"] });
    expect(result.secrets).toEqual({ webhookSecret: "s3cr3t" });
    expect(result.value.target).toBe("https://backstage.example.com");
  });

  it("treats the clear sentinel on a type-specific secret as clear", () => {
    const form = defineForm(
      z.object({
        target: z.string().min(1),
        pathPattern: z.string().default(".checkstack/**/*.yaml"),
        syncInterval: z.number().int().default(300),
        deletionPolicy: z.enum(DELETION_POLICIES).default("orphan"),
        webhookSecret: z.union([z.string(), z.unknown()]).optional(),
      }),
      {},
    );
    const result = parseProviderConfig({
      form,
      config: { target: "x", webhookSecret: SECRET_CLEAR_SENTINEL },
      secretFields: ["authToken", "webhookSecret"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.secrets).toEqual({ webhookSecret: "" });
  });
});
