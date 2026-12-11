import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import {
  BUILTIN_FIELD_KINDS,
  listDefinedOptionsResolvers,
} from "../core/common/src/field.ts";
import {
  FieldRendererSlot,
  OptionsResolverSlot,
} from "../core/frontend-api/src/form-slots.ts";
import { loadFrontendPlugins } from "./lib/load-frontend-plugins.ts";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";
import { toJsonSchema } from "../core/common/src/schema-utils.ts";
import {
  extractFormReferences,
  readExportPath,
  type FormReference,
} from "./check-form-references.logic.ts";

/**
 * Guard 5 (critic-3 section 5): every `field.resource` / `field.options` /
 * `field.custom` reference in the repo resolves to a registered resource type,
 * a contributed options list and a field renderer. This replaces the runtime
 * "resolver not found" / plain-input fallback a typo used to produce.
 *
 * - A resource type must be one the backend registers
 *   (`access-registry.snapshot.json`, itself guarded by `access-registry.test.ts`).
 * - An options list is a `defineOptionsResolver` ref exported from a
 *   `*-common` package, and some frontend contributes it through
 *   `OptionsResolverSlot`. The only plain-string ids allowed are the
 *   provider/page lists below, resolved by the page that renders the form.
 * - A field kind is a `defineFieldKind` exported from a `*-common` package (or
 *   a built-in kind) and some frontend renders it through `FieldRendererSlot`
 *   (built-in kinds other than `resource` render inside the shared form).
 */

const ROOT = join(import.meta.dir, "..");

/**
 * Plain-string options ids a page resolves itself, never contributed through
 * the slot. Each needs a reason.
 */
const PAGE_RESOLVED_OPTIONS: Record<string, string> = {
  connectionOptions:
    "Integration actions: the automation editor resolves connections of the provider server-side (integration.resolveConnectionOptions).",
  projectOptions: "Jira provider connection options, resolved server-side per connection.",
  componentOptions: "Jira provider connection options, resolved server-side per connection.",
  issueTypeOptions: "Jira provider connection options, resolved server-side per connection.",
  priorityOptions: "Jira provider connection options, resolved server-side per connection.",
  fieldOptions: "Jira provider connection options, resolved server-side per connection.",
  transitionOptions: "Jira provider connection options, resolved server-side per connection.",
  teamOptions: "Teams provider connection options, resolved server-side per connection.",
  channelOptions: "Teams provider connection options, resolved server-side per connection.",
  roomOptions: "Webex provider connection options, resolved server-side per connection.",
  roleOptions:
    "LDAP/SAML role mapping: the auth strategy settings page passes the role list it already loaded.",
  aiSkillOptions: "The automation editor resolves AI skills itself (ai.listSkills).",
};

const SOURCE_GLOBS = ["core/*/src/**/*.ts", "core/*/src/**/*.tsx", "plugins/*/src/**/*.ts", "plugins/*/src/**/*.tsx"];
const COMMON_GLOBS = ["core/*-common/src/index.ts", "plugins/*-common/src/index.ts"];

let references: FormReference[] = [];
const commonExports = new Map<string, unknown>();
let contributedResolvers = new Set<string>();
let renderedKinds = new Set<string>();
let registeredResourceTypes = new Set<string>();
/** `x-options-resolver` values of the config schemas plugins register at boot. */
const registeredResolverIds = new Map<string, string>();

/** The definition keys that hold a user-edited config schema. */
const CONFIG_KEYS = ["config", "configSchema", "userConfig", "layoutConfig"] as const;

function collectResolverIds(node: unknown, owner: string): void {
  if (typeof node !== "object" || node === null) return;
  const record = node as Record<string, unknown>;
  const id = record["x-options-resolver"];
  if (typeof id === "string" && !registeredResolverIds.has(id)) {
    registeredResolverIds.set(id, owner);
  }
  for (const value of Object.values(record)) collectResolverIds(value, owner);
}

beforeAll(async () => {
  for (const pattern of SOURCE_GLOBS) {
    for await (const file of new Glob(pattern).scan(ROOT)) {
      if (/\.(?:test|it\.test|stories)\.tsx?$/.test(file)) continue;
      if (file.endsWith("core/common/src/field.ts")) continue;
      // Generated files (the docs index) quote documentation examples.
      if (file.includes("/generated/")) continue;
      references.push(
        ...extractFormReferences({ file, source: readFileSync(join(ROOT, file), "utf8") }),
      );
    }
  }
  references = references.toSorted((a, b) => a.at.localeCompare(b.at));

  const commonModule = (await import("../core/common/src/index.ts")) as Record<string, unknown>;
  for (const [name, value] of Object.entries(commonModule)) commonExports.set(name, value);
  for (const pattern of COMMON_GLOBS) {
    for await (const file of new Glob(pattern).scan(ROOT)) {
      const mod = (await import(join(ROOT, file))) as Record<string, unknown>;
      for (const [name, value] of Object.entries(mod)) commonExports.set(name, value);
    }
  }

  // Runtime sweep: references built from constants a static scan cannot read
  // (provider option ids kept in a local object, say).
  const captured = await captureRegistrations({ root: ROOT });
  for (const { pluginId, id, definition } of captured.definitions) {
    if (typeof definition !== "object" || definition === null) continue;
    for (const key of CONFIG_KEYS) {
      const value = (definition as Record<string, unknown>)[key];
      const schema =
        typeof value === "object" && value !== null && "_zod" in value
          ? value
          : typeof value === "object" && value !== null && "schema" in value
            ? (value as { schema: unknown }).schema
            : undefined;
      if (typeof schema !== "object" || schema === null || !("_zod" in schema)) continue;
      try {
        collectResolverIds(toJsonSchema(schema as Parameters<typeof toJsonSchema>[0], { io: "input" }), `${pluginId}.${id}:${key}`);
      } catch {
        // form-hints.test.ts reports a schema that does not convert.
      }
    }
  }

  const { plugins, errors } = await loadFrontendPlugins();
  expect(errors).toEqual([]);
  const extensions = plugins.flatMap((plugin) => plugin.extensions ?? []);
  contributedResolvers = new Set(
    extensions
      .filter((extension) => extension.slot.id === OptionsResolverSlot.id)
      .map((extension) => (extension.metadata as { resolver: string }).resolver),
  );
  renderedKinds = new Set(
    extensions
      .filter((extension) => extension.slot.id === FieldRendererSlot.id)
      .map((extension) => (extension.metadata as { kind: string }).kind),
  );

  const snapshot = JSON.parse(
    readFileSync(join(import.meta.dir, "access-registry.snapshot.json"), "utf8"),
  ) as { resourceTypes: string[] | Record<string, unknown> };
  registeredResourceTypes = new Set(
    Array.isArray(snapshot.resourceTypes)
      ? snapshot.resourceTypes
      : Object.keys(snapshot.resourceTypes),
  );
}, 120_000);

describe("form field references resolve", () => {
  test("the scan sees the references", () => {
    expect(references.filter((ref) => ref.kind === "resource").length).toBeGreaterThan(8);
    expect(references.filter((ref) => ref.kind === "resolver-ref").length).toBeGreaterThan(8);
  });

  test("every resource field names a registered resource type", () => {
    const problems = references
      .filter((ref) => ref.kind === "resource")
      .flatMap((ref) => {
        const type = readExportPath({ exports: commonExports, path: ref.value });
        if (typeof type !== "string") {
          return [`${ref.at}: ${ref.value} is not a ResourceType exported from a *-common package`];
        }
        return registeredResourceTypes.has(type)
          ? []
          : [`${ref.at}: resource type "${type}" is not registered by any backend`];
      });
    expect(problems).toEqual([]);
  });

  test("every options list is a defined ref some frontend contributes", () => {
    const defined = new Set<string>(listDefinedOptionsResolvers().map((ref) => ref.id));
    const problems = references
      .filter((ref) => ref.kind === "resolver-ref" || ref.kind === "resolver-literal")
      .flatMap((ref) => {
        if (ref.kind === "resolver-literal") {
          if (ref.value in PAGE_RESOLVED_OPTIONS) return [];
          return [
            `${ref.at}: "${ref.value}" is a plain string; define it with defineOptionsResolver in a *-common package`,
          ];
        }
        const value = readExportPath({ exports: commonExports, path: ref.value });
        const id =
          typeof value === "object" && value !== null && "id" in value
            ? String((value as { id: unknown }).id)
            : undefined;
        if (id === undefined || !defined.has(id)) {
          return [`${ref.at}: ${ref.value} is not a defineOptionsResolver ref exported from a *-common package`];
        }
        return contributedResolvers.has(id)
          ? []
          : [`${ref.at}: no frontend contributes options list "${id}" through OptionsResolverSlot`];
      });
    expect(problems).toEqual([]);
  });

  test("every defined options list is contributed", () => {
    const missing = listDefinedOptionsResolvers()
      .map((ref) => ref.id)
      .filter((id) => !contributedResolvers.has(id));
    expect(missing).toEqual([]);
  });

  test("every field kind has a renderer", () => {
    const builtin = new Set<string>(Object.values(BUILTIN_FIELD_KINDS).map((kind) => kind.id));
    // The shared form renders the other built-in kinds itself.
    expect(renderedKinds.has(BUILTIN_FIELD_KINDS.resource.id)).toBe(true);
    const problems = references
      .filter((ref) => ref.kind === "field-kind")
      .flatMap((ref) => {
        const kind = readExportPath({ exports: commonExports, path: ref.value });
        const id =
          typeof kind === "object" && kind !== null && "id" in kind
            ? String((kind as { id: unknown }).id)
            : undefined;
        if (id === undefined) {
          return [`${ref.at}: ${ref.value} is not a field kind exported from a *-common package`];
        }
        return builtin.has(id) || renderedKinds.has(id)
          ? []
          : [`${ref.at}: no frontend renders field kind "${id}" through FieldRendererSlot`];
      });
    expect(problems).toEqual([]);
  });

  test("every options list a registered config schema uses resolves", () => {
    const defined = new Set<string>(listDefinedOptionsResolvers().map((ref) => ref.id));
    const problems = [...registeredResolverIds]
      .filter(([id]) => !(id in PAGE_RESOLVED_OPTIONS))
      .flatMap(([id, owner]) => {
        if (!defined.has(id)) {
          return [`${owner}: "${id}" is not a defineOptionsResolver ref`];
        }
        return contributedResolvers.has(id)
          ? []
          : [`${owner}: no frontend contributes options list "${id}"`];
      });
    expect(registeredResolverIds.size).toBeGreaterThan(5);
    expect(problems).toEqual([]);
  });

  test("every page-resolved options id is still used", () => {
    const literals = new Set([
      ...references.filter((ref) => ref.kind === "resolver-literal").map((ref) => ref.value),
      ...registeredResolverIds.keys(),
    ]);
    expect(Object.keys(PAGE_RESOLVED_OPTIONS).filter((id) => !literals.has(id))).toEqual([]);
  });
});
