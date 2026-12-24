import { beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";
import { z } from "zod";
import { resolveText, toJsonSchema, type Text } from "../core/common/src/index.ts";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";

/**
 * Guard for the words and examples of every check type and check item, read
 * from what the plugins register, so a new plugin is covered at once:
 *
 * - every check type says what a check of it looks at (`example`) and whether
 *   the connection alone is a check (BC-46);
 * - every check item is offered: a type to pick starts with it, or "Add check
 *   item" lists it for that type (BC-45);
 * - a field that takes an address shows an example of one, and no description
 *   repeats its label (BC-47);
 * - no text uses the names of the code: collector, strategy, templating (BC-48).
 */

const ROOT = path.join(import.meta.dir, "..");

interface Field {
  where: string;
  key: string;
  label: string;
  description: string;
  placeholder: string;
  choices: boolean;
  type: unknown;
}

interface CheckType {
  id: string;
  label: string;
  example: string;
  connectionIsTheCheck: unknown;
  transport: string;
  templates: Array<{ label: string; description: string; featured: boolean; items: string[] }>;
  texts: string[];
}

interface CheckItem {
  id: string;
  label: string;
  transports: string[];
  texts: string[];
}

const types: CheckType[] = [];
const items: CheckItem[] = [];
const fields: Field[] = [];

/** A definition is a class instance, which `z.record` refuses. */
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const record = (value: unknown) => (isRecord(value) ? value : undefined);
const text = (value: unknown) => (value === undefined ? "" : resolveText(value as Text));
const transportOf = (value: unknown, fallback: string) => {
  const id = record(value)?.pluginId;
  return typeof id === "string" ? id : fallback;
};

/** Every field of a JSON schema, nested objects and lists included. */
function collectFields({ where, schema }: { where: string; schema: unknown }): void {
  const node = record(schema);
  if (!node) return;
  for (const [key, value] of Object.entries(record(node.properties) ?? {})) {
    const property = record(value);
    if (!property || property["x-hidden"] === true) continue;
    const spelled = key.replaceAll(/([a-z])([A-Z])/g, "$1 $2");
    fields.push({
      where,
      key,
      label: typeof property.title === "string" ? property.title : spelled,
      description: typeof property.description === "string" ? property.description : "",
      placeholder: typeof property["x-placeholder"] === "string" ? property["x-placeholder"] : "",
      choices: Array.isArray(property.enum) || property["x-options-resolver"] !== undefined,
      type: property.type,
    });
    collectFields({ where: `${where}.${key}`, schema: property });
    collectFields({ where: `${where}.${key}`, schema: property.items });
  }
}

beforeAll(async () => {
  const { definitions } = await captureRegistrations({ root: ROOT });
  for (const { pluginId, id, definition } of definitions) {
    const it = record(definition);
    if (!it) continue;
    const isType = typeof it.createClient === "function" && "transport" in it;
    const isItem = typeof it.execute === "function" && Array.isArray(it.supportedPlugins);
    if (!isType && !isItem) continue;
    const where = `${pluginId}.${id}`;
    const schema = record(it.config)?.schema;
    if (schema instanceof z.ZodType) collectFields({ where, schema: toJsonSchema(schema) });
    const texts = [text(it.label), text(it.description)];
    if (isType) {
      const templates = (Array.isArray(it.templates) ? it.templates : []).map((raw) => {
        const template = record(raw) ?? {};
        return {
          label: text(template.label),
          description: text(template.description),
          featured: template.featuredOrder !== undefined,
          items: (Array.isArray(template.collectors) ? template.collectors : []).map((item) =>
            String(record(item)?.collectorId),
          ),
        };
      });
      types.push({
        id: where,
        label: text(it.label),
        example: text(it.example),
        connectionIsTheCheck: it.connectionIsTheCheck,
        transport: transportOf(it.transport, pluginId),
        templates,
        texts: [...texts, text(it.example), text(it.setupInstructions), ...templates.flatMap((t) => [t.label, t.description])],
      });
    } else {
      items.push({
        id: where,
        label: text(it.label),
        transports: (it.supportedPlugins as unknown[]).map((ref) => transportOf(ref, pluginId)),
        texts,
      });
    }
  }
}, 120_000);

const plain = (value: string) => value.toLowerCase().replaceAll(/[^a-z0-9]+/g, " ").trim();

describe("the words of every check type and check item", () => {
  test("the harness sees them", () => {
    expect(types.length).toBeGreaterThan(20);
    expect(items.length).toBeGreaterThan(30);
    expect(fields.length).toBeGreaterThan(100);
  });

  test("every check type says what it looks at and whether the connection is the check", () => {
    expect(
      types.filter((type) => type.example === "" || typeof type.connectionIsTheCheck !== "boolean").map(({ id }) => id),
    ).toEqual([]);
  });

  test("a check type whose connection is not a check starts with something to look at", () => {
    expect(
      types
        .filter((type) => type.connectionIsTheCheck === false)
        .filter((type) => type.templates.some((template) => template.items.length === 0))
        .map(({ id }) => id),
    ).toEqual([]);
  });

  test("every check item can be reached from a check type", () => {
    const transports = new Set(types.map(({ transport }) => transport));
    const started = new Set(types.flatMap((type) => type.templates.flatMap((template) => template.items)));
    expect(
      items
        .filter((item) => !started.has(item.id) && !item.transports.some((transport) => transports.has(transport)))
        .map(({ id }) => id),
    ).toEqual([]);
  });

  test("the types offered first have a description", () => {
    expect(
      types.flatMap((type) =>
        type.templates.filter((t) => t.featured && t.description === "").map((t) => `${type.id}: ${t.label}`),
      ),
    ).toEqual([]);
  });

  test("a type to pick is called the same as the check item it starts with", () => {
    const label = new Map(items.map((item) => [item.id, item.label]));
    const own = types.flatMap((type) => type.templates.map((template) => ({ type, template })));
    const wrong = own.flatMap(({ type, template }) => {
      const item = label.get(template.items[0] ?? "");
      // Several types may start with the same item under their own names, and
      // the one HTTP request everybody wants is called after its use.
      const shared = own.filter((other) => other.template.items[0] === template.items[0]).length > 1;
      if (!item || shared || type.templates.length === 1 || template.label === "Website or API") return [];
      return plain(item) === plain(template.label) ? [] : [`${type.id}: "${template.label}" starts with "${item}"`];
    });
    expect(wrong).toEqual([]);
  });

  test("a field for an address or a namespace shows an example of one", () => {
    const address = /(url|host|hostname|domain|endpoint|namespace)$/i;
    expect(
      fields
        .filter((field) => address.test(field.key) && field.type === "string" && !field.choices)
        .filter((field) => field.placeholder === "")
        .map((field) => `${field.where}.${field.key}`),
    ).toEqual([]);
  });

  test("no description repeats its label", () => {
    expect(
      fields
        .filter((field) => field.description !== "")
        .filter((field) => {
          const said = plain(field.description).replace(/^(the|a|an) /, "");
          return said === plain(field.label) || (said.split(" ").length <= 3 && said.endsWith(plain(field.label)));
        })
        .map((field) => `${field.where}.${field.key}: "${field.label}" / "${field.description}"`),
    ).toEqual([]);
  });

  test("no text uses the names of the code", () => {
    const code = /\b(collectors?|strateg(?:y|ies)|templating|instances?)\b/i;
    const found = [
      ...[...types, ...items].flatMap(({ id, texts }) => texts.filter((t) => code.test(t)).map((t) => `${id}: ${t}`)),
      ...fields
        .flatMap(({ where, key, label, description }) => [label, description].map((t) => ({ where, key, t })))
        .filter(({ t }) => code.test(t))
        .map(({ where, key, t }) => `${where}.${key}: ${t}`),
    ];
    expect(found).toEqual([]);
  });
});
