/**
 * Pure checks behind `scripts/check-ai-surface.ts`, the whole-surface AI tool
 * drift guard. Everything here is a function of plain data (names, texts,
 * schemas), so it is unit-tested without booting any plugin; the script builds
 * the REAL tool set and feeds it in.
 */

import { z } from "zod";
import {
  extractAiToolPlaceholders,
  replaceAiToolPlaceholders,
} from "../core/common/src/ai-exposure.ts";
import { extractErrorMessage } from "../core/common/src/error-utils.ts";

export type SurfaceProblemKind =
  | "tool-name"
  | "tool-title"
  | "alias-clash"
  | "unresolved-placeholder"
  | "bare-tool-reference"
  | "dangling-hand-tool"
  | "invalid-exposure"
  | "registration"
  | "missing-alias"
  | "uncovered-source"
  | "input-schema"
  | "output-schema"
  | "approval-claim"
  | "instructions-length"
  | "settings-ai-tool"
  | "tool-name-stability"
  | "card-id";

export interface SurfaceProblem {
  kind: SurfaceProblemKind;
  /** The tool, section or procedure the problem belongs to. */
  subject: string;
  message: string;
}

/** Provider tool-name constraint (letters, digits, "_" and "-"). */
const PROVIDER_SAFE = /^[a-zA-Z0-9_-]+$/;
/** A dotted `plugin.name` token as it would be written for a tool reference. */
const DOTTED_TOKEN = /(?<![\w.<{])[a-z][a-zA-Z0-9]*\.[a-zA-Z][a-zA-Z0-9]*(?![\w.>}(])/g;

/** Every registered tool name must be provider-safe and unique. */
export function checkProviderSafeNames({
  names,
}: {
  names: readonly string[];
}): SurfaceProblem[] {
  const problems: SurfaceProblem[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    if (!PROVIDER_SAFE.test(name)) {
      problems.push({
        kind: "tool-name",
        subject: name,
        message: "tool name is not provider-safe (letters, digits, _ and - only)",
      });
    }
    if (seen.has(name)) {
      problems.push({
        kind: "tool-name",
        subject: name,
        message: "tool name is registered more than once",
      });
    }
    seen.add(name);
  }
  return problems;
}

/** `catalog_listSystems` -> `catalog list systems`: the id read as words. */
function idAsWords({ name }: { name: string }): string {
  return name
    .replaceAll(/([a-z\d])([A-Z])/g, "$1 $2")
    .replaceAll(/[_.-]+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Every tool carries a REQUIRED human title written by the plugin that owns it
 * (rule R6: no fallback to the id). The title must be non-empty, must not be
 * the id or the id read as words (`Catalog list systems`), must read as prose
 * (no `_`, and a single word is not dotted or camelCase), and must be unique, because the chat status line,
 * the approval card and the tool pickers all show it in place of the id.
 */
export function checkToolTitles({
  tools,
}: {
  tools: ReadonlyArray<{ name: string; title: string }>;
}): SurfaceProblem[] {
  const problems: SurfaceProblem[] = [];
  const owners = new Map<string, string>();
  for (const { name, title } of tools) {
    const text = title.trim();
    if (text === "") {
      problems.push({
        kind: "tool-title",
        subject: name,
        message: "tool has an empty title; the owning plugin must name it",
      });
      continue;
    }
    const lowered = text.toLowerCase();
    if (
      lowered === name.toLowerCase() ||
      lowered === idAsWords({ name })
    ) {
      problems.push({
        kind: "tool-title",
        subject: name,
        message: `title "${text}" is just the tool id; write a real human name`,
      });
    } else if (text.includes("_") || (!/\s/.test(text) && /[.]|[a-z][A-Z]/.test(text))) {
      problems.push({
        kind: "tool-title",
        subject: name,
        message: `title "${text}" looks like an identifier; write a human name`,
      });
    }
    const other = owners.get(lowered);
    if (other === undefined) {
      owners.set(lowered, name);
    } else {
      problems.push({
        kind: "tool-title",
        subject: name,
        message: `title "${text}" is already used by ${other}; titles must be unique`,
      });
    }
  }
  return problems;
}

/**
 * No registered tool (or alias) may take the name of an MCP-only meta tool
 * (`ai_getGuidance`, `ai_callTool`, ...). The MCP server answers those names
 * itself, so a registry tool with the same name would be unreachable over MCP.
 */
export function checkReservedNames({
  names,
  reserved,
}: {
  names: readonly string[];
  reserved: readonly string[];
}): SurfaceProblem[] {
  const reservedSet = new Set(reserved);
  return names
    .filter((name) => reservedSet.has(name))
    .map((name) => ({
      kind: "tool-name" as const,
      subject: name,
      message:
        "name is reserved for an MCP meta tool (see core/ai-backend/src/mcp/meta-tools.ts)",
    }));
}

/**
 * Clients cut long MCP `initialize.instructions`: Claude Code keeps the first
 * 4096 characters and drops the rest, which once silently cut the domain
 * guidance mid-sentence. Keep the rendered instructions under that cap (long
 * prose belongs in a guide served by `ai_getGuidance`).
 */
export const MCP_INSTRUCTIONS_MAX_CHARS = 4096;

export function checkInstructionsLength({
  source,
  text,
  maxChars = MCP_INSTRUCTIONS_MAX_CHARS,
}: {
  source: string;
  text: string;
  maxChars?: number;
}): SurfaceProblem[] {
  if (text.length <= maxChars) return [];
  return [
    {
      kind: "instructions-length",
      subject: source,
      message: `is ${text.length} characters; MCP clients cut it at ${maxChars}. Move long prose into a guidance section (served on demand by ai_getGuidance).`,
    },
  ];
}

/**
 * Every alias must point at a registered tool. (An alias spelled like a
 * DIFFERENT real tool is harmless: the registry resolves a real name before an
 * alias, so the explicitly named tool wins.)
 */
export function checkAliases({
  aliases,
  toolNames,
}: {
  aliases: ReadonlyMap<string, string>;
  toolNames: ReadonlySet<string>;
}): SurfaceProblem[] {
  const problems: SurfaceProblem[] = [];
  for (const [alias, target] of aliases) {
    if (!toolNames.has(target)) {
      problems.push({
        kind: "alias-clash",
        subject: alias,
        message: `alias points at "${target}", which is not a registered tool`,
      });
    }
  }
  return problems;
}

/** A `<pluginId>.<procedureKey>` spelling that must resolve to a given tool. */
export interface AliasExpectation {
  alias: string;
  /** Provider-safe name of the tool the alias must resolve to, when known. */
  expectedTarget?: string;
}

/**
 * Every projected procedure (and every `handTool` procedure) must resolve by
 * its `<pluginId>.<procedureKey>` spelling, whatever name the tool carries, so a
 * description written against either form works.
 */
export function checkDefaultAliases({
  expectations,
  resolveName,
}: {
  expectations: readonly AliasExpectation[];
  resolveName: (name: string) => string | undefined;
}): SurfaceProblem[] {
  const problems: SurfaceProblem[] = [];
  for (const { alias, expectedTarget } of expectations) {
    const resolved = resolveName(alias);
    if (resolved === undefined) {
      problems.push({
        kind: "missing-alias",
        subject: alias,
        message: "does not resolve to any tool",
      });
    } else if (expectedTarget !== undefined && resolved !== expectedTarget) {
      problems.push({
        kind: "missing-alias",
        subject: alias,
        message: `resolves to "${resolved}" instead of "${expectedTarget}"`,
      });
    }
  }
  return problems;
}

/**
 * Packages that register hand-authored tools or guidance must be instantiated
 * by the guard; a package the guard does not know about would escape it.
 */
export function checkCoveredSources({
  found,
  covered,
}: {
  /** Packages whose source registers tools or guidance. */
  found: readonly string[];
  /** Packages the guard instantiates. */
  covered: ReadonlySet<string>;
}): SurfaceProblem[] {
  return found
    .filter((pkg) => !covered.has(pkg))
    .map(
      (pkg): SurfaceProblem => ({
        kind: "uncovered-source",
        subject: pkg,
        message:
          "registers AI tools or guidance but is not instantiated by scripts/check-ai-surface.ts; add it to HAND_AUTHORED_SOURCES",
      }),
    );
}

/** A piece of model-facing prose to audit. */
export interface SurfaceText {
  /** Where it came from, e.g. `tool incident_list` or `guidance healthcheck.onboarding`. */
  source: string;
  /** The text as written (placeholders still present). */
  text: string;
}

/** Every `{{tool:...}}` placeholder in `texts` must resolve to a registered tool. */
export function checkPlaceholders({
  texts,
  resolveName,
}: {
  texts: readonly SurfaceText[];
  resolveName: (name: string) => string | undefined;
}): SurfaceProblem[] {
  const problems: SurfaceProblem[] = [];
  for (const { source, text } of texts) {
    const reported = new Set<string>();
    for (const reference of extractAiToolPlaceholders({ text })) {
      if (resolveName(reference) !== undefined || reported.has(reference)) {
        continue;
      }
      reported.add(reference);
      problems.push({
        kind: "unresolved-placeholder",
        subject: source,
        message: `{{tool:${reference}}} does not resolve to any registered tool or alias`,
      });
    }
  }
  return problems;
}

/**
 * A dotted tool name written in prose instead of a `{{tool:...}}` placeholder
 * would drift from the provider-safe name the model actually sees. Placeholders
 * are stripped first; any remaining `plugin.name` token that resolves to a
 * registered tool is reported. `texts` are the RESOLVED prose (placeholders
 * already replaced), so only hand-typed references remain.
 */
export function checkBareToolReferences({
  texts,
  resolveName,
}: {
  texts: readonly SurfaceText[];
  resolveName: (name: string) => string | undefined;
}): SurfaceProblem[] {
  const problems: SurfaceProblem[] = [];
  for (const { source, text } of texts) {
    const reported = new Set<string>();
    const stripped = replaceAiToolPlaceholders({ text, replace: () => " " });
    for (const match of stripped.matchAll(DOTTED_TOKEN)) {
      const token = match[0];
      if (reported.has(token) || resolveName(token) === undefined) continue;
      reported.add(token);
      problems.push({
        kind: "bare-tool-reference",
        subject: source,
        message: `"${token}" names a tool in plain text; write {{tool:${token}}} so it resolves to the name the model sees`,
      });
    }
  }
  return problems;
}

/** A tool's schemas, as the serializers read them. */
export interface SurfaceSchemaTool<TSchema> {
  name: string;
  input: TSchema;
  output?: TSchema;
}

function isObjectSchema(schema: unknown): boolean {
  return (
    typeof schema === "object" &&
    schema !== null &&
    (schema as { type?: unknown }).type === "object"
  );
}

function describeError(error: unknown): string {
  return extractErrorMessage(error, String(error));
}

/**
 * Convert every tool's schemas with the SAME serializer MCP and chat use. The
 * input must come out as a JSON object schema (providers and MCP reject
 * anything else) and neither conversion may throw.
 */
export function checkToolSchemas<TSchema>({
  tools,
  toInputJsonSchema,
  toJsonSchema,
}: {
  tools: readonly SurfaceSchemaTool<TSchema>[];
  /** Request-side serializer (zod INPUT mode), as MCP and chat advertise inputs. */
  toInputJsonSchema: (schema: TSchema) => unknown;
  /** Response-side serializer (zod OUTPUT mode). */
  toJsonSchema: (schema: TSchema) => unknown;
}): SurfaceProblem[] {
  const problems: SurfaceProblem[] = [];
  for (const tool of tools) {
    try {
      const input = toInputJsonSchema(tool.input);
      if (!isObjectSchema(input)) {
        problems.push({
          kind: "input-schema",
          subject: tool.name,
          message: `input schema is not a JSON object schema (type: ${JSON.stringify(
            (input as { type?: unknown } | undefined)?.type ?? null,
          )})`,
        });
      }
    } catch (error) {
      problems.push({
        kind: "input-schema",
        subject: tool.name,
        message: `input schema cannot be converted: ${describeError(error)}`,
      });
    }
    if (tool.output === undefined) continue;
    try {
      toJsonSchema(tool.output);
    } catch (error) {
      problems.push({
        kind: "output-schema",
        subject: tool.name,
        message: `output schema cannot be converted: ${describeError(error)}`,
      });
    }
  }
  return problems;
}

/** Every `description` string in a JSON schema, with the property path it sits on. */
export function collectSchemaDescriptions({
  schema,
  path = "",
}: {
  schema: unknown;
  path?: string;
}): Array<{ path: string; text: string }> {
  if (Array.isArray(schema)) {
    return schema.flatMap((item, index) =>
      collectSchemaDescriptions({ schema: item, path: `${path}[${index}]` }),
    );
  }
  if (typeof schema !== "object" || schema === null) return [];
  const out: Array<{ path: string; text: string }> = [];
  for (const [key, value] of Object.entries(schema)) {
    if (key === "description" && typeof value === "string") {
      out.push({ path, text: value });
      continue;
    }
    // Property NAMES (the keys under `properties`) are not keywords.
    out.push(
      ...collectSchemaDescriptions({
        schema: value,
        path: path ? `${path}.${key}` : key,
      }),
    );
  }
  return out;
}

/**
 * Field descriptions inside a tool's schemas are model-facing prose too, but
 * nothing resolves `{{tool:...}}` placeholders there. So they may carry neither
 * a placeholder (it would reach the model verbatim) nor a hand-typed dotted tool
 * name (it would drift from the provider-safe name the model sees).
 */
export function checkSchemaDescriptions<TSchema>({
  tools,
  toInputJsonSchema,
  toJsonSchema,
  resolveName,
}: {
  tools: readonly SurfaceSchemaTool<TSchema>[];
  toInputJsonSchema: (schema: TSchema) => unknown;
  toJsonSchema: (schema: TSchema) => unknown;
  resolveName: (name: string) => string | undefined;
}): SurfaceProblem[] {
  const problems: SurfaceProblem[] = [];
  for (const tool of tools) {
    for (const [label, schema, convert] of [
      ["input", tool.input, toInputJsonSchema],
      ["output", tool.output, toJsonSchema],
    ] as const) {
      if (schema === undefined) continue;
      let converted: unknown;
      try {
        converted = convert(schema);
      } catch {
        continue; // reported by checkToolSchemas
      }
      const texts = collectSchemaDescriptions({ schema: converted }).map(
        ({ path, text }): SurfaceText => ({
          source: `tool ${tool.name} ${label} schema ${path || "(root)"}`,
          text,
        }),
      );
      for (const { source, text } of texts) {
        if (text.includes("{{tool:")) {
          problems.push({
            kind: "unresolved-placeholder",
            subject: source,
            message:
              "contains a {{tool:...}} placeholder, which is not resolved inside schema descriptions; describe the tool in prose instead",
          });
        }
      }
      problems.push(...checkBareToolReferences({ texts, resolveName }));
    }
  }
  return problems;
}

/** The slice of a contract-tool sync report the guard turns into problems. */
export interface SyncReportLike {
  danglingHandTools: Array<{
    pluginId: string;
    procedureKey: string;
    handTool: string;
  }>;
  invalid: Array<{ pluginId: string; procedureKey: string; reason: string }>;
  unresolvedPlaceholders: Array<{ toolName: string; reference: string }>;
}

/** Turn a contract-tool sync report into guard problems. */
export function problemsFromSyncReport({
  report,
}: {
  report: SyncReportLike;
}): SurfaceProblem[] {
  return [
    ...report.invalid.map(
      (item): SurfaceProblem => ({
        kind: "invalid-exposure",
        subject: `${item.pluginId}.${item.procedureKey}`,
        message: item.reason,
      }),
    ),
    ...report.danglingHandTools.map(
      (item): SurfaceProblem => ({
        kind: "dangling-hand-tool",
        subject: `${item.pluginId}.${item.procedureKey}`,
        message: `ai.handTool "${item.handTool}" names no registered hand-authored tool`,
      }),
    ),
    ...report.unresolvedPlaceholders.map(
      (item): SurfaceProblem => ({
        kind: "unresolved-placeholder",
        subject: `tool ${item.toolName}`,
        message: `{{tool:${item.reference}}} does not resolve to any registered tool or alias`,
      }),
    ),
  ];
}

/** Group problems for printing: one block per kind, sorted. */
export function formatProblems({
  problems,
}: {
  problems: readonly SurfaceProblem[];
}): string {
  const byKind = new Map<SurfaceProblemKind, SurfaceProblem[]>();
  for (const problem of problems) {
    byKind.set(problem.kind, [...(byKind.get(problem.kind) ?? []), problem]);
  }
  const lines: string[] = [];
  for (const [kind, items] of [...byKind].toSorted(([a], [b]) =>
    a.localeCompare(b),
  )) {
    lines.push(`\n  ${kind} (${items.length}):`);
    for (const item of items.toSorted((a, b) =>
      a.subject.localeCompare(b.subject),
    )) {
      lines.push(`    - ${item.subject}: ${item.message}`);
    }
  }
  return lines.join("\n");
}

/**
 * Phrases that describe the in-app chat's propose/confirm flow. A tool
 * description reaches EVERY transport verbatim (chat, the headless agent and
 * external MCP clients), but only the chat has a confirmation card: over MCP a
 * write applies directly once the client's own tool approval passes. A claim
 * about who approves is therefore wrong on most transports and belongs in the
 * chat prompt sections, never in a tool description. Matched case-insensitively.
 */
export const APPROVAL_FLOW_PHRASES: readonly string[] = [
  "must approve",
  "never deletes directly",
  "never applies directly",
  "never writes directly",
  "confirmation card",
  "confirm card",
  "approval card",
  "awaits approval",
  "requires approval",
  "requires confirmation",
  "after the user confirms",
  "until the user confirms",
  "user must confirm",
  "person must confirm",
  "proposes the change",
  "propose the change",
];

/**
 * Tool descriptions (and guidance) must state the effect plainly and make no
 * claim about who approves it; see {@link APPROVAL_FLOW_PHRASES}.
 */
export function checkApprovalClaims({
  texts,
}: {
  texts: readonly SurfaceText[];
}): SurfaceProblem[] {
  const problems: SurfaceProblem[] = [];
  for (const { source, text } of texts) {
    const lower = text.toLowerCase();
    for (const phrase of APPROVAL_FLOW_PHRASES) {
      if (!lower.includes(phrase)) continue;
      problems.push({
        kind: "approval-claim",
        subject: source,
        message: `mentions "${phrase}": tool text is served to MCP clients too, where no confirmation card exists; state the effect plainly and keep approval wording in the chat prompt sections`,
      });
    }
  }
  return problems;
}

/** The part of a settings page descriptor the `aiTools` check reads. */
export interface SettingsAiToolsPage {
  id: string;
  sections: ReadonlyArray<{ id: string; aiTools?: readonly string[] }>;
}

/**
 * Every `aiTools` entry of a settings section must name a real AI tool (or an
 * alias that resolves to one). `command.findSettings` hands these names to an
 * agent, so a typo, a renamed procedure or an `ai.exclude`d procedure would
 * send it to a tool that does not exist.
 */
export function checkSettingsAiTools({
  pages,
  resolveName,
}: {
  pages: readonly SettingsAiToolsPage[];
  resolveName: (name: string) => string | undefined;
}): SurfaceProblem[] {
  const problems: SurfaceProblem[] = [];
  for (const page of pages) {
    for (const section of page.sections) {
      for (const tool of section.aiTools ?? []) {
        if (resolveName(tool) === undefined) {
          problems.push({
            kind: "settings-ai-tool",
            subject: `settings ${page.id}/${section.id}`,
            message: `aiTools names "${tool}", which is not a registered AI tool or alias`,
          });
        }
      }
    }
  }
  return problems;
}

/**
 * The recorded tool-name surface: every canonical tool name with its effect and
 * every alias with the tool it resolves to. Tool names are persisted (AI
 * memories, skills, conversations, automations), so this is the "data never
 * breaks" baseline: names may be added, never removed or re-pointed.
 */
export const ToolNameSnapshotSchema = z.object({
  tools: z.record(z.string(), z.object({ effect: z.string() })),
  aliases: z.record(z.string(), z.string()),
});
export type ToolNameSnapshot = z.infer<typeof ToolNameSnapshotSchema>;

export function buildToolNameSnapshot({
  tools,
  aliases,
}: {
  tools: ReadonlyArray<{ id: string; effect: string }>;
  aliases: ReadonlyMap<string, string>;
}): ToolNameSnapshot {
  const sortedTools = tools.toSorted((a, b) => a.id.localeCompare(b.id));
  const sortedAliases = [...aliases].toSorted(([a], [b]) => a.localeCompare(b));
  return {
    tools: Object.fromEntries(
      sortedTools.map((tool) => [tool.id, { effect: tool.effect }]),
    ),
    aliases: Object.fromEntries(sortedAliases),
  };
}

/**
 * Fail when a recorded tool disappeared or changed effect, or a recorded alias
 * stopped resolving to the same tool. New tools and aliases are fine.
 */
export function checkToolNameStability({
  baseline,
  current,
}: {
  baseline: ToolNameSnapshot;
  current: ToolNameSnapshot;
}): SurfaceProblem[] {
  const problems: SurfaceProblem[] = [];
  for (const [name, { effect }] of Object.entries(baseline.tools)) {
    const now = current.tools[name];
    if (now === undefined) {
      problems.push({
        kind: "tool-name-stability",
        subject: name,
        message:
          "tool existed in scripts/fixtures/ai-tool-names.json but is no longer registered; stored memories, skills and conversations may name it. Keep the name, or add a forward-only data migration and re-record with --update-tool-names",
      });
    } else if (now.effect !== effect) {
      problems.push({
        kind: "tool-name-stability",
        subject: name,
        message: `effect changed from ${effect} to ${now.effect}`,
      });
    }
  }
  for (const [alias, target] of Object.entries(baseline.aliases)) {
    const now = current.aliases[alias];
    if (now === undefined && current.tools[alias] !== undefined) continue;
    if (now !== target) {
      problems.push({
        kind: "tool-name-stability",
        subject: alias,
        message:
          now === undefined
            ? `alias to "${target}" no longer resolves`
            : `alias now resolves to "${now}" instead of "${target}"`,
      });
    }
  }
  return problems;
}

interface CardSchemaNode {
  properties?: Record<string, CardSchemaNode>;
  items?: CardSchemaNode;
  anyOf?: CardSchemaNode[];
  oneOf?: CardSchemaNode[];
  allOf?: CardSchemaNode[];
}

/** Every property path of an input schema (arrays without indexes). */
function inputPaths({ node, path }: { node: CardSchemaNode | undefined; path: string }): string[] {
  if (!node) return [];
  return [
    ...Object.entries(node.properties ?? {}).flatMap(([key, child]) => {
      const next = path === "" ? key : `${path}.${key}`;
      return [next, ...inputPaths({ node: child, path: next })];
    }),
    ...[node.items, ...(node.anyOf ?? []), ...(node.oneOf ?? []), ...(node.allOf ?? [])].flatMap(
      (child) => inputPaths({ node: child, path }),
    ),
  ];
}

/**
 * A hand-authored write tool's card must be able to name every id of its input.
 * `isUnnamed` is the card's own classification of one input path.
 */
export function checkCardIdFields({
  tools,
}: {
  tools: ReadonlyArray<{
    name: string;
    inputSchema: unknown;
    isUnnamed: (path: string) => boolean;
  }>;
}): SurfaceProblem[] {
  return tools.flatMap((tool) =>
    [...new Set(inputPaths({ node: tool.inputSchema as CardSchemaNode, path: "" }))]
      .filter((path) => tool.isUnnamed(path))
      .map((path): SurfaceProblem => ({
        kind: "card-id",
        subject: tool.name,
        message: `the confirm card cannot name "${path}"; declare it in the tool's \`names\``,
      })),
  );
}
