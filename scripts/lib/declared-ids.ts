/**
 * Reads the id a `define*` / `create*` call declares from the syntax tree.
 *
 * Every declaring helper takes one object with `plugin` and the LOCAL `id`, and
 * the id everyone else sees is `<pluginId>.<id>`. A source scan has to put the
 * two together the same way.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

/** The initializer of one property of an object literal. */
export function propertyOf({
  object,
  name,
}: {
  object: ts.Node | undefined;
  name: string;
}): ts.Expression | undefined {
  if (!object || !ts.isObjectLiteralExpression(object)) return undefined;
  for (const property of object.properties) {
    if (
      ts.isPropertyAssignment(property) &&
      (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
      property.name.text === name
    ) {
      return property.initializer;
    }
  }
  return undefined;
}

export function stringOf({
  node,
}: {
  node: ts.Node | undefined;
}): string | undefined {
  return node && ts.isStringLiteralLike(node) ? node.text : undefined;
}

/** The plugin id a package's own `plugin-metadata.ts` declares. */
export function pluginIdOfPackage({ dir }: { dir: string }): string | undefined {
  for (const name of ["plugin-metadata.ts", "pluginMetadata.ts"]) {
    const file = path.join(dir, "src", name);
    if (!existsSync(file)) continue;
    const match = /pluginId:\s*"([^"]+)"/.exec(readFileSync(file, "utf8"));
    if (match) return match[1];
  }
  return undefined;
}

/**
 * The plugin id behind a `plugin:` argument: written out, `corePlugin`, or the
 * `pluginMetadata` imported from a package (the declaring one by default).
 */
export function pluginIdOfArgument({
  argument,
  root,
  dir,
}: {
  argument: ts.Expression | undefined;
  root: string;
  dir: string;
}): string | undefined {
  if (!argument) return undefined;
  const written = stringOf({
    node: propertyOf({ object: argument, name: "pluginId" }),
  });
  if (written) return written;
  if (!ts.isIdentifier(argument)) return undefined;
  if (argument.text === "corePlugin") return "core";
  for (const statement of argument.getSourceFile().statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const from = stringOf({ node: statement.moduleSpecifier });
    const bindings = statement.importClause?.namedBindings;
    if (
      from?.startsWith("@checkstack/") &&
      bindings &&
      ts.isNamedImports(bindings) &&
      bindings.elements.some((element) => element.name.text === argument.text)
    ) {
      const name = from.replace("@checkstack/", "");
      return (
        pluginIdOfPackage({ dir: path.join(root, "core", name) }) ??
        pluginIdOfPackage({ dir: path.join(root, "plugins", name) })
      );
    }
  }
  return pluginIdOfPackage({ dir });
}

/** `<pluginId>.<id>` of a `define*({ plugin, id, ... })` call. */
export function declaredIdOf({
  call,
  root,
  dir,
}: {
  call: ts.CallExpression;
  root: string;
  /** The package the call is in. */
  dir: string;
}): string | undefined {
  const [options] = call.arguments;
  const id = stringOf({ node: propertyOf({ object: options, name: "id" }) });
  const pluginId = pluginIdOfArgument({
    argument: propertyOf({ object: options, name: "plugin" }),
    root,
    dir,
  });
  return id && pluginId ? `${pluginId}.${id}` : undefined;
}
