/**
 * Every frontend-facing id that plugin authors build against: slot ids,
 * `FieldKind` ids, `OptionsResolverRef` ids and `defineMessages` keys, each with
 * the package that owns it. A third-party plugin carries these ids inside its
 * own bundle, so renaming or removing one silently disconnects every plugin
 * built against the old id (no compile error, nothing renders).
 * `frontend-contract-ids.test.ts` fails on a removal, a rename or a move of an
 * id to another package; an ADDITION is allowed and is recorded by running
 * `bun run scripts/lib/frontend-contract-ids.ts`.
 *
 * The scan is static (the TypeScript syntax tree), so it also sees an id whose
 * slot no first-party plugin fills.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

export const CONTRACT_IDS_FIXTURE =
  "scripts/fixtures/frontend-contract-ids.json";

export interface ContractIds {
  /** Slot id -> owning package. */
  slots: Record<string, string>;
  /** `FieldKind` id -> owning package. */
  fieldKinds: Record<string, string>;
  /** `OptionsResolverRef` id -> owning package. */
  optionsResolvers: Record<string, string>;
  /** Message key (`<pluginId>.<key>`) -> owning package. */
  messages: Record<string, string>;
  /**
   * `x-*` JSON-schema hint name (a `ConfigMeta` key) -> owning package. Plugin
   * authors write these into their config schemas (`.meta({ "x-secret": ... })`)
   * and every form renderer reads them: a removed or renamed hint silently
   * stops working in every plugin built against it.
   */
  configHints: Record<string, string>;
}

/** Where the `ConfigMeta` interface (the `x-*` hint vocabulary) lives. */
const CONFIG_META_FILE = "core/common/src/zod-config.ts";

const ROOT = path.join(import.meta.dir, "..", "..");
const SOURCE_ROOTS = ["core", "plugins"];
const SKIP =
  /(^|\/)(node_modules|\.tsbuild|\.fixtures|dist|generated|stories|e2e)(\/|$)|\.test\.tsx?$|\.d\.ts$/;

function listSourceFiles({ dir }: { dir: string }): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const rel = path.relative(ROOT, full);
    if (SKIP.test(rel)) continue;
    let stat;
    try {
      stat = statSync(full);
    } catch {
      continue; // a temporary file another process removed
    }
    if (stat.isDirectory()) out.push(...listSourceFiles({ dir: full }));
    else if (/\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

function packageOf({
  file,
}: {
  file: string;
}): { name: string; dir: string } | undefined {
  let dir = path.dirname(file);
  while (dir.startsWith(ROOT) && dir !== ROOT) {
    try {
      const pkg = JSON.parse(
        readFileSync(path.join(dir, "package.json"), "utf8"),
      ) as {
        name?: string;
      };
      if (pkg.name) return { name: pkg.name, dir };
    } catch {
      // keep walking up
    }
    dir = path.dirname(dir);
  }
  return undefined;
}

function pluginIdOf({ dir }: { dir: string }): string | undefined {
  for (const candidate of ["src/plugin-metadata.ts", "src/pluginMetadata.ts"]) {
    try {
      const text = readFileSync(path.join(dir, candidate), "utf8");
      const match = /pluginId:\s*"([^"]+)"/.exec(text);
      if (match) return match[1];
    } catch {
      // not there
    }
  }
  return undefined;
}

function stringOf({ node }: { node: ts.Node | undefined }): string | undefined {
  return node !== undefined &&
    (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    ? node.text
    : undefined;
}

function propertyName({ name }: { name: ts.PropertyName }): string | undefined {
  return ts.isIdentifier(name) || ts.isStringLiteral(name)
    ? name.text
    : undefined;
}

function idProperty({
  node,
}: {
  node: ts.Node | undefined;
}): string | undefined {
  if (node === undefined || !ts.isObjectLiteralExpression(node))
    return undefined;
  for (const property of node.properties) {
    if (
      ts.isPropertyAssignment(property) &&
      propertyName({ name: property.name }) === "id"
    ) {
      return stringOf({ node: property.initializer });
    }
  }
  return undefined;
}

/** Where a `defineMessages` call gets its plugin id: its first argument, else the package's metadata. */
function messagesPluginId({
  metadataArg,
  dir,
}: {
  metadataArg: ts.Expression | undefined;
  dir: string;
}): string | undefined {
  if (metadataArg && ts.isObjectLiteralExpression(metadataArg)) {
    for (const property of metadataArg.properties) {
      if (
        ts.isPropertyAssignment(property) &&
        propertyName({ name: property.name }) === "pluginId"
      ) {
        const literal = stringOf({ node: property.initializer });
        if (literal !== undefined) return literal;
      }
    }
  }
  return pluginIdOf({ dir });
}

/** Record the ids declared by one call expression, when it is one of the id-minting calls. */
function collectCall({
  node,
  owner,
  result,
}: {
  node: ts.CallExpression;
  owner: { name: string; dir: string };
  result: ContractIds;
}): void {
  if (!ts.isIdentifier(node.expression)) return;
  switch (node.expression.text) {
    case "createSlot": {
      const id = stringOf({ node: node.arguments[0] });
      if (id !== undefined) result.slots[id] = owner.name;
      break;
    }
    // The platform's own kinds, whose ids predate the `<pluginId>.<name>` rule.
    case "registerFieldKind":
    case "defineFieldKind": {
      const id = idProperty({ node: node.arguments[0] });
      if (id !== undefined) result.fieldKinds[id] = owner.name;
      break;
    }
    case "defineOptionsResolver": {
      const id = idProperty({ node: node.arguments[0] });
      if (id !== undefined) result.optionsResolvers[id] = owner.name;
      break;
    }
    case "defineMessages": {
      const [metadataArg, messagesArg] = node.arguments;
      const pluginId = messagesPluginId({ metadataArg, dir: owner.dir });
      if (
        pluginId &&
        messagesArg &&
        ts.isObjectLiteralExpression(messagesArg)
      ) {
        for (const property of messagesArg.properties) {
          const key =
            ts.isPropertyAssignment(property) ||
            ts.isShorthandPropertyAssignment(property)
              ? propertyName({ name: property.name })
              : undefined;
          if (key) result.messages[`${pluginId}.${key}`] = owner.name;
        }
      }
      break;
    }
    default: {
      break;
    }
  }
}

/** Walk a syntax tree and collect every id-minting call in it. */
function collectTree({
  node,
  owner,
  result,
}: {
  node: ts.Node;
  owner: { name: string; dir: string };
  result: ContractIds;
}): void {
  if (ts.isCallExpression(node)) collectCall({ node, owner, result });
  ts.forEachChild(node, (child) => collectTree({ node: child, owner, result }));
}

function sortKeys({
  record,
}: {
  record: Record<string, string>;
}): Record<string, string> {
  return Object.fromEntries(
    Object.entries(record).toSorted(([a], [b]) => (a < b ? -1 : 1)),
  );
}

/** Record every `x-*` key declared on the `ConfigMeta` interface. */
function collectConfigHints({ result }: { result: ContractIds }): void {
  const file = path.join(ROOT, CONFIG_META_FILE);
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const owner = packageOf({ file });
  if (!owner) throw new Error(`No package found for ${CONFIG_META_FILE}`);
  const visit = (node: ts.Node): void => {
    if (ts.isInterfaceDeclaration(node) && node.name.text === "ConfigMeta") {
      for (const member of node.members) {
        const name =
          ts.isPropertySignature(member) && member.name
            ? propertyName({ name: member.name })
            : undefined;
        if (name?.startsWith("x-")) result.configHints[name] = owner.name;
      }
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

/** Scan the repository and return every contract id with its owning package. */
export function scanContractIds(): ContractIds {
  const result: ContractIds = {
    slots: {},
    fieldKinds: {},
    optionsResolvers: {},
    messages: {},
    configHints: {},
  };
  collectConfigHints({ result });
  for (const sourceRoot of SOURCE_ROOTS) {
    for (const file of listSourceFiles({ dir: path.join(ROOT, sourceRoot) })) {
      let text: string;
      try {
        text = readFileSync(file, "utf8");
      } catch {
        continue;
      }
      if (
        !/createSlot|(?:define|register)FieldKind|defineOptionsResolver|defineMessages/.test(
          text,
        )
      ) {
        continue;
      }
      const owner = packageOf({ file });
      if (!owner) continue;
      const source = ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        true,
      );
      collectTree({ node: source, owner, result });
    }
  }
  return {
    slots: sortKeys({ record: result.slots }),
    fieldKinds: sortKeys({ record: result.fieldKinds }),
    optionsResolvers: sortKeys({ record: result.optionsResolvers }),
    messages: sortKeys({ record: result.messages }),
    configHints: sortKeys({ record: result.configHints }),
  };
}

if (import.meta.main) {
  const ids = scanContractIds();
  writeFileSync(
    path.join(ROOT, CONTRACT_IDS_FIXTURE),
    `${JSON.stringify(ids, null, 2)}\n`,
  );
  console.log(
    `Wrote ${CONTRACT_IDS_FIXTURE}: ${Object.keys(ids.slots).length} slots, ${Object.keys(ids.fieldKinds).length} field kinds, ${Object.keys(ids.optionsResolvers).length} options resolvers, ${Object.keys(ids.messages).length} messages, ${Object.keys(ids.configHints).length} config hints.`,
  );
}
