import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import ts from "typescript";

/**
 * A stored secret must not follow a changed address: saves and tests compare
 * the fields marked `x-destination` and ask for the secret again when one
 * changes. That only works when every address is marked, so a config schema
 * that declares a secret may not have an unmarked address field.
 *
 * Mark it with `configString({ "x-destination": true })`,
 * `secret({ "x-destination": true })` or `field.text({ destination: true })`.
 */
const ROOT = path.resolve(import.meta.dir, "..");

const ADDRESS_NAME =
  /^(?:url|host|hostname|port|endpoint|server|address|authMount|namespace)$|(?:Url|URL|Host|Hostname|Port|Endpoint|Server|Address)$/;
/** A text field whose schema says it holds a URL. */
const URL_SCHEMA = /\.url\(|format:\s*"url"/;
/**
 * Addresses no stored secret is ever sent to, with the reason. A new entry is
 * right only for an address that receives no credential.
 */
const NOT_A_DESTINATION: Readonly<Record<string, readonly string[]>> = {
  // Where the phone provider or the PBX reaches Checkstack.
  "plugins/voice-twilio-backend/src/config.ts": ["publicBaseUrl"],
  "plugins/voice-sip-backend/src/config.ts": ["publicAddress", "localSipPort"],
  // The private key signs requests and decrypts answers; it is never sent.
  "plugins/auth-saml-backend/src/index.ts": ["idpMetadataUrl", "idpSingleSignOnUrl"],
};
const DESTINATION_MARK = /x-destination|x-step-destination|destination:\s*true/;
const SECRET = /\bsecret[A-Za-z]*\(|"x-secret":\s*true/;
/** Holds no address: a person's mail address, an enum, a number of items. */
const NOT_AN_ADDRESS = /\.email\(|field\.email/;

interface SchemaProperty {
  name: string;
  text: string;
}

/** The properties of every object literal given to `object(...)` / `extend(...)`. */
function schemaProperties(node: ts.Node, file: ts.SourceFile): SchemaProperty[] {
  const found: SchemaProperty[] = [];
  const visit = (child: ts.Node): void => {
    if (ts.isCallExpression(child) && ts.isPropertyAccessExpression(child.expression)) {
      const method = child.expression.name.text;
      const [shape] = child.arguments;
      if (
        ["object", "looseObject", "strictObject", "extend"].includes(method) &&
        shape &&
        ts.isObjectLiteralExpression(shape)
      ) {
        for (const property of shape.properties) {
          if (!ts.isPropertyAssignment(property)) continue;
          found.push({
            name: property.name.getText(file).replaceAll('"', ""),
            text: property.initializer.getText(file),
          });
        }
      }
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/** Unmarked address fields of the config schemas of one source file. */
export function findUnmarkedAddresses({ source }: { source: string }): string[] {
  const file = ts.createSourceFile("source.ts", source, ts.ScriptTarget.Latest, true);
  const declarations = new Map<string, ts.Node>();
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      declarations.set(declaration.name.getText(file), declaration);
    }
  }

  /** A declaration with every same-file declaration it builds on. */
  const closure = (name: string): ts.Node[] => {
    const seen = new Set<string>();
    const nodes: ts.Node[] = [];
    const add = (next: string) => {
      const node = declarations.get(next);
      if (!node || seen.has(next)) return;
      seen.add(next);
      nodes.push(node);
      const walk = (child: ts.Node): void => {
        if (ts.isIdentifier(child)) add(child.text);
        ts.forEachChild(child, walk);
      };
      walk(node);
    };
    add(name);
    return nodes;
  };

  const unmarked = new Set<string>();
  for (const name of declarations.keys()) {
    const properties = closure(name).flatMap((node) => schemaProperties(node, file));
    const secrets = properties.filter((property) => SECRET.test(property.text));
    for (const property of properties) {
      const isAddress = ADDRESS_NAME.test(property.name) || URL_SCHEMA.test(property.text);
      // An address that is the only secret redirects nothing else.
      const hasOtherSecret = secrets.some((secret) => secret !== property);
      if (!isAddress || !hasOtherSecret) continue;
      if (DESTINATION_MARK.test(property.text) || NOT_AN_ADDRESS.test(property.text)) continue;
      // A later version may re-wrap a marked field (`previousShape.url`).
      const rewrapped =
        new RegExp(String.raw`(?:Shape|\.shape)\.${property.name}\b`).test(property.text) &&
        properties.some(
          (other) => other.name === property.name && DESTINATION_MARK.test(other.text),
        );
      if (rewrapped) continue;
      unmarked.add(property.name);
    }
  }
  return [...unmarked];
}

function sourceFiles(): string[] {
  return [...new Glob("{core,plugins}/*/src/**/*.ts").scanSync({ cwd: ROOT })].filter(
    (file) =>
      !/\.(?:test|it\.test|d)\.ts$/.test(file) &&
      !file.includes("/generated/") &&
      !file.includes("node_modules") &&
      // Generated re-exports and test doubles.
      !file.startsWith("core/sdk/") &&
      !file.startsWith("core/test-utils"),
  );
}

describe("config schemas with secrets mark their address fields", () => {
  it("finds an unmarked address next to a secret", () => {
    const source = `
      const base = z.object({ baseUrl: z.string().url(), token: secret() });
      const next = base.extend({ proxyHost: configString({}) });
      const marked = z.object({ host: configString({ "x-destination": true }), password: secret() });
      const open = z.object({ url: z.string() });
      const only = z.object({ webhookUrl: secret().url() });
      const both = z.object({ url: secret().url(), signingSecret: secret() });
    `;
    expect(findUnmarkedAddresses({ source }).toSorted()).toEqual(["baseUrl", "proxyHost", "url"]);
  });

  it("has no unmarked address field in the repository", () => {
    const hits = sourceFiles().flatMap((file) => {
      const source = readFileSync(path.join(ROOT, file), "utf8");
      if (!SECRET.test(source)) return [];
      return findUnmarkedAddresses({ source })
        .filter((name) => !NOT_A_DESTINATION[file]?.includes(name))
        .map((name) => `${file}: ${name}`);
    });
    expect(hits).toEqual([]);
  });
});
